'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { mkhedruli, normKey, upperLatin } from '@/lib/text';
import { useRouter } from 'next/navigation';
import { Alert, inputClass } from '@/components/ui';
import LocationStatus from '@/components/location-status';
import { currentPosition } from '@/lib/geo';
import Scanner from '../../scanner';
import MediaUpload from './done/media-upload';
import {
  assetGroups,
  findAsset,
  browseRegister,
  responsibleNames,
  saveAssetCheck,
  type AssetHit,
} from '../../assets-actions';
import {
  canPrintBluetooth,
  canvasToZpl,
  drawLabel,
  forgetPrinter,
  phoneLabelSize,
  printZplBluetooth,
  testZpl,
} from '@/lib/zebra';
import {
  isOffline,
  keepRegister,
  onOutbox,
  pendingInRoom,
  queueCheck,
  storedRegister,
} from '@/lib/outbox';

import SerialField from './serial-field';
import ExtraFields from './extra-fields';
import AssetAutoFill from './asset-auto-fill';
import { checkAssetPhotos, type AssetPhotoCheck } from '../../ai-actions';
import ComboInput from '@/components/combo-input';

/** Bluetooth LE printing worked on this phone (the test label went through). */
function bleWorks() {
  try {
    return localStorage.getItem('zebra-ble') === '1';
  } catch {
    return false;
  }
}

type Condition = 'new' | 'good' | 'damaged' | 'writeoff';
/** Full words and a colour each (Giorgi, 29.11: initials are not enough). */
export const CONDITIONS: { value: Condition; label: string; tone: string }[] = [
  { value: 'new', label: 'ახალი', tone: 'border-[#2563eb] bg-[#2563eb]/10 text-[#1d4ed8]' },
  { value: 'good', label: 'ნორმალური', tone: 'border-match bg-match/10 text-match' },
  { value: 'damaged', label: 'დაზიანებული', tone: 'border-review bg-review/10 text-review' },
  {
    value: 'writeoff',
    label: 'გამოუსადეგარი',
    tone: 'border-mismatch bg-mismatch/10 text-mismatch',
  },
];

type Card = AssetHit & { surplus: boolean };

/**
 * Fixed assets in one room: scan the label (or type the inventory number or
 * name), confirm what it is, mark its condition, then take photos (overall
 * view, label/serial plate, defects) and a video. Not in the register →
 * surplus. Found in a different room than the register says → moved.
 */
export default function AssetPanel({
  stocktakeId,
  locationId,
  room,
  companyId,
  userId,
  author,
  company,
  branch,
  recorded = 0,
  backHref,
  title,
  footer = null,
}: {
  stocktakeId: string;
  locationId: string;
  room: string;
  companyId: string;
  userId: string;
  author: string;
  company: string;
  branch: string | null;
  recorded?: number;
  backHref: string;
  title: string;
  /** Room controls, shown only between items. */
  footer?: React.ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<AssetHit[] | null>(null);
  // 🔍 with nothing typed: the register to scroll and filter by name.
  const [browse, setBrowse] = useState(false);
  // "Manual entry": number / name typed, register list to pick from.
  const [manual, setManual] = useState(false);
  const [card, setCard] = useState<Card | null>(null);
  const [condition, setCondition] = useState<Condition>('good');
  const [responsible, setResponsible] = useState('');
  const [serial, setSerial] = useState('');
  const [note, setNote] = useState('');
  const [needsLabel, setNeedsLabel] = useState(false);
  // At least one photo of every asset before moving on.
  const [shots, setShots] = useState(0);
  // AI: do the first photos show what the register line says? (Giorgi, 07.12)
  const [aiCheck, setAiCheck] = useState<AssetPhotoCheck | 'busy' | null>(null);
  const aiStarted = useRef(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  // The serial plate's photo: saved with the asset's photos once the asset is.
  const [platePhotos, setPlatePhotos] = useState<File[]>([]);
  const [extra, setExtra] = useState<Record<string, string>>({});
  // Back from the photo step to the filled-in card.
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [pos, setPos] = useState<{ lat: number; lng: number; accuracy: number } | null | undefined>(
    undefined,
  );
  const router = useRouter();
  const [people, setPeople] = useState<string[]>([]);
  // Sticker unreadable: everything on one responsible person.
  const [person, setPerson] = useState('');
  const [groups, setGroups] = useState<string[]>([]);
  const [group, setGroup] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [qty, setQty] = useState('1');
  // The last asset finished in this room, shown big until the next scan.
  const [labelDone, setLabelDone] = useState(false);
  // The register, also kept on the phone for lookups with no connection.
  const [reg, setReg] = useState<AssetHit[]>([]);
  // Assets of this room saved offline, still waiting to be sent.
  const [pendingHere, setPendingHere] = useState(0);
  useEffect(() => {
    browseRegister(stocktakeId, room)
      .then((r) => {
        setReg(r);
        keepRegister(stocktakeId, r);
      })
      .catch(() => storedRegister(stocktakeId).then(setReg));
    const count = () => pendingInRoom(locationId).then(setPendingHere);
    count();
    return onOutbox(count);
  }, [stocktakeId, room, locationId]);

  /** Lookup in the register kept on the phone (no connection). */
  function localFind(text: string): AssetHit[] {
    const code = upperLatin(mkhedruli(text.replace(/\s+/g, '')));
    const exact = reg.filter(
      (h) => h.invNo === code || (h.serial && upperLatin(h.serial) === code),
    );
    if (exact.length) return exact;
    const t = text.toLowerCase();
    return reg.filter((h) => h.name.toLowerCase().includes(t)).slice(0, 30);
  }

  useEffect(() => {
    currentPosition().then(setPos);
    responsibleNames()
      .then(setPeople)
      .catch(() => {});
    assetGroups()
      .then(setGroups)
      .catch(() => {});
  }, []);

  function open(h: AssetHit, surplus = false) {
    setCard({ ...h, surplus });
    setHits(null);
    setCondition('good');
    setResponsible(h.responsible ?? '');
    setSerial(h.serial ?? '');
    setGroup(h.group ?? '');
    setBrand(h.brand ?? '');
    setModel(h.model ?? '');
    setQty(String(h.qty ?? 1));
    setNote('');
    setNeedsLabel(false);
    setPlatePhotos([]);
    setAiCheck(null);
    aiStarted.current = false;
    setExtra({ ...(h.extra ?? {}) });
    setSavedId(h.checkedId);
    setLabelDone(false);
    setShots(0);
    setManual(false);
    setMessage(null);
  }

  function surplus(inv: string, label: boolean) {
    open(
      {
        registerId: null,
        invNo: inv,
        name: '',
        room: null,
        responsible: null,
        serial: null,
        checkedId: null,
        checkedRoom: null,
      },
      true,
    );
    setNeedsLabel(label);
  }

  function search(q: string) {
    const text = q.trim();
    if (!text) {
      start(async () => {
        const all = await browseRegister(stocktakeId, room).catch(() => reg);
        if (!all.length) return;
        setMessage(null);
        setBrowse(true);
        setHits(all);
      });
      return;
    }
    // A web address QR (menu, advert) is not an inventory label.
    if (/^(https?:\/\/|www\.)/i.test(text)) {
      setMessage({ tone: 'error', text: 'ეს ვებ-ლინკის QR-ია, ინვენტარის ეტიკეტი არ არის.' });
      return;
    }
    setBrowse(false);
    setQuery(text);
    start(async () => {
      const found = await findAsset(stocktakeId, text).catch((e) => {
        if (isOffline(e)) return localFind(text);
        throw e;
      });
      const exact = found.find((h) => h.invNo === upperLatin(mkhedruli(text.replace(/\s+/g, ''))));
      if (exact) return open(exact, !exact.registerId);
      if (found.length) return setHits(found);
      // Not in the register: a code-looking text is the number of a surplus asset.
      if (/^[\p{L}\d][\p{L}\d\-/.]{1,30}$/u.test(text)) surplus(upperLatin(text), false);
      else setMessage({ tone: 'error', text: `„${text}“ რეესტრში ვერ მოიძებნა.` });
    });
  }

  function save(label = needsLabel) {
    if (!card) return;
    // An asset without a number gets one now; it goes on its new QR label.
    const invNo = card.invNo || `N-${Date.now().toString().slice(-6)}`;
    if (invNo !== card.invNo) setCard({ ...card, invNo });
    const input = {
      registerId: card.registerId,
      invNo,
      name: card.name,
      condition,
      responsible,
      serial,
      needsLabel: label,
      note,
      group,
      brand,
      model,
      qty: Number(qty.replace(',', '.')) || 1,
      extra,
      lat: pos?.lat ?? null,
      lng: pos?.lng ?? null,
    };
    start(async () => {
      let res: { error?: string | null; id?: string };
      try {
        res = isOffline()
          ? { id: await queueCheck(stocktakeId, locationId, input) }
          : await saveAssetCheck(stocktakeId, locationId, input);
      } catch (e) {
        if (!isOffline(e))
          return setMessage({ tone: 'error', text: 'ვერ შეინახა. სცადე თავიდან.' });
        // No connection: kept on the phone, sent when the signal is back.
        res = { id: await queueCheck(stocktakeId, locationId, input) };
      }
      if (res.error) return setMessage({ tone: 'error', text: res.error });
      navigator.vibrate?.([40, 40, 40]);
      // A new name ("ოფისი") is offered on the next asset straight away.
      const who = responsible.trim();
      if (who) setPeople((p) => (p.includes(who) ? p : [...p, who]));
      setSavedId(res.id ?? null);
      setEditing(false);
      setMessage(null);
    });
  }

  /**
   * "Print sticker": the phone's print dialog opens at once with only the QR
   * label on the page (the phone's roll size); meanwhile the asset is saved, and back from
   * the dialog the counter is on the photo / video step.
   */
  function printAndSave() {
    if (!card || !card.name.trim()) return;
    const size = phoneLabelSize();
    const invNo = card.invNo || `N-${Date.now().toString().slice(-6)}`;
    if (invNo !== card.invNo) setCard({ ...card, invNo });
    // Straight to the Zebra over Bluetooth LE only once the test label has worked
    // on this phone; otherwise the phone's print dialog (Zebra Print service).
    if (canPrintBluetooth() && bleWorks()) {
      const label = drawLabel(size, { code: invNo, title: card.name, footer: company });
      setMessage({ tone: 'info', text: '🖨 იბეჭდება…' });
      printZplBluetooth(canvasToZpl(label))
        .then(() => {
          setMessage({ tone: 'info', text: '✓ სტიკერი დაიბეჭდა' });
          setNeedsLabel(true);
          setLabelDone(true);
        })
        .catch((e: unknown) => {
          forgetPrinter();
          const why = e instanceof Error ? e.message : String(e);
          setMessage({
            tone: 'error',
            text: /cancel/i.test(why)
              ? 'პრინტერი არ აირჩიე. დააჭირე ისევ და სიიდან აირჩიე Zebra.'
              : `პრინტერთან კავშირი ვერ დამყარდა (${why}). ჩართე პრინტერი და Bluetooth, და სცადე ისევ.`,
          });
        });
      if (savedId && !editing) return;
      save(true);
      return;
    }
    document.getElementById('print-label')?.remove();
    const img = document.createElement('img');
    img.id = 'print-label';
    img.src = drawLabel(size, { code: invNo, title: card.name, footer: company }).toDataURL(
      'image/png',
    );
    img.style.display = 'none';
    img.style.setProperty('--label-w', `${size.w}mm`);
    img.style.setProperty('--label-h', `${size.h}mm`);
    const page = document.createElement('style');
    page.textContent = `@media print { @page { size: ${size.w}mm ${size.h}mm; margin: 0; } #print-label { display: block !important; } }`;
    document.body.append(img, page);
    const cleanup = () => {
      img.remove();
      page.remove();
    };
    // Android fires "afterprint" before the print service has drawn the page,
    // so the label stays until the counter is back in the app (or 2 minutes).
    const back = () => {
      if (document.visibilityState === 'visible') setTimeout(cleanup, 1500);
    };
    document.addEventListener('visibilitychange', back);
    setTimeout(() => {
      cleanup();
      document.removeEventListener('visibilitychange', back);
    }, 120_000);
    setNeedsLabel(true);
    setLabelDone(true);
    // Print at once, inside the tap: iPhone Safari blocks a print started
    // later (after a promise) as "automatic printing".
    window.print();
    if (savedId && !editing) return;
    save(true);
  }

  function next() {
    if (card && savedId) navigator.vibrate?.([60, 40, 60]);
    setCard(null);
    setSavedId(null);
    setEditing(false);
    setQuery('');
    setManual(false);
    setHits(null);
    setMessage(null);
    if (!isOffline()) router.refresh(); // the item count picks up the new asset
  }

  const normRoom = normKey;
  const moved = card && !card.surplus && card.room && normRoom(card.room) !== normRoom(room);

  // Back one step, keeping what was filled in: photos → card → scan → the stocktake.
  function back() {
    if (card && savedId && !editing) return setEditing(true);
    if (card && !savedId) return next();
    if (card && editing) return setEditing(false);
    if (manual) {
      setManual(false);
      setHits(null);
      return setQuery('');
    }
    router.push(backHref);
  }

  // The saved item is already in `recorded` once the page refreshes.
  const itemNo = (savedId && !card?.checkedId ? recorded : recorded + 1) + pendingHere;

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={back}
          className="inline-flex w-fit items-center gap-2 rounded-control border border-rule-strong px-4 py-2 text-base font-medium text-ink"
        >
          ← დაბრუნება
        </button>
        <h1 className="truncate text-2xl font-semibold">{title}</h1>
      </div>
      <p className="text-center text-3xl font-semibold tabular-nums">
        ინვენტარი №{Math.max(1, itemNo)}
      </p>
      <section className="grid gap-3 rounded-control border border-rule/70 p-4">
        {!card && (
          <>
            {pos === null && (
              <LocationStatus pos={pos} onRetry={async () => setPos(await currentPosition(8000))} />
            )}
            <Scanner label="ეტიკეტის სკანირება" onCode={search} variant="big" />
            {!manual ? (
              <button
                type="button"
                onClick={() => {
                  setManual(true);
                  search('');
                }}
                className="rounded-control border-2 border-rule-strong px-4 py-4 text-center text-lg font-semibold text-ink"
              >
                ✍ ხელით შევსება
              </button>
            ) : (
              <>
                {/* Typing filters the register; Enter looks the number up. */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    search(query);
                  }}
                >
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    autoFocus
                    enterKeyHint="search"
                    placeholder="ნომერი ან დასახელება"
                    className={`${inputClass} py-4 text-lg`}
                  />
                </form>
                {/* Sticker unreadable: pick the person, see all on them. */}
                <ComboInput
                  value={person}
                  onChange={setPerson}
                  options={people}
                  placeholder="👤 პასუხისმგებელი — ყველა მასზე რიცხული"
                />
                <button
                  type="button"
                  onClick={() =>
                    surplus(
                      /^[\p{L}\d][\p{L}\d\-/.]{1,30}$/u.test(query.trim())
                        ? upperLatin(query.trim())
                        : '',
                      true,
                    )
                  }
                  className="rounded-control border-2 border-rule-strong px-4 py-3 text-center text-base font-semibold text-ink"
                >
                  ＋ რეესტრში არ არის — ახალი ნივთი
                </button>
              </>
            )}
            {hits && (
              <ul className={`grid gap-1 ${browse ? 'max-h-[60vh] overflow-y-auto' : ''}`}>
                {(browse && (query.trim() || person.trim())
                  ? hits.filter(
                      (h) =>
                        `${h.name} ${h.invNo} ${h.serial ?? ''} ${h.responsible ?? ''}`
                          .toLowerCase()
                          .includes(query.trim().toLowerCase()) &&
                        (h.responsible ?? '').toLowerCase().includes(person.trim().toLowerCase()),
                    )
                  : hits
                ).map((h) => (
                  <li key={h.invNo}>
                    <button
                      type="button"
                      onClick={() => open(h, !h.registerId)}
                      className="w-full rounded-control border border-rule px-3 py-2 text-left"
                    >
                      <span className="font-medium">{h.name}</span>
                      <span className="block text-xs text-ink-faint">
                        {h.invNo}
                        {h.room ? ` · ${h.room}` : ''}
                        {h.responsible ? ` · ${h.responsible}` : ''}
                        {h.checkedId ? ' · ✓ უკვე ჩაწერილია' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {card && (
          <div className="grid gap-3">
            <div>
              {card.surplus ? (
                <p className="text-xl font-semibold text-mismatch">აღმოჩენილი მეტობა</p>
              ) : (
                <p className="text-lg font-semibold">{card.name}</p>
              )}
              {!card.surplus && (
                <p className="text-sm text-ink-faint">
                  {card.invNo}
                  {card.room ? ` · რეესტრით: ${card.room}` : ''}
                </p>
              )}
              {moved && (
                <p className="mt-1 text-sm font-semibold text-review">
                  ⚠ სხვა ოთახშია — ჩაიწერება როგორც გადაადგილებული
                </p>
              )}
              {card.checkedId && !savedId && (
                <p className="mt-1 text-sm text-review">
                  უკვე ჩაწერილია{card.checkedRoom ? ` (${card.checkedRoom})` : ''}. შენახვა
                  განაახლებს.
                </p>
              )}
            </div>

            {(!savedId || editing) && (
              <>
                {card.surplus && (
                  <div className="grid gap-2">
                    <input
                      value={card.invNo}
                      onChange={(e) => setCard({ ...card, invNo: upperLatin(e.target.value) })}
                      placeholder="საინვენტარო № (თუ აქვს)"
                      className={`${inputClass} text-base`}
                    />
                    <input
                      value={card.name}
                      onChange={(e) => setCard({ ...card, name: e.target.value })}
                      placeholder="დასახელება, მარკა, ფერი"
                      className={`${inputClass} text-base`}
                    />
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {CONDITIONS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setCondition(c.value)}
                      className={`rounded-control border-2 px-2 py-3 text-base font-semibold ${condition === c.value ? c.tone : 'border-rule text-ink-soft'}`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <ComboInput
                  value={group}
                  onChange={setGroup}
                  options={groups}
                  placeholder="ჯგუფი — მაგ. ავეჯი, კომპიუტერული ტექნიკა"
                />
                <AssetAutoFill
                  brand={brand}
                  model={model}
                  serial={serial}
                  onCondition={(c, why) => {
                    setCondition(c);
                    if (why && !note.trim()) setNote(why);
                  }}
                  onFill={(f) => {
                    if (f.brand) setBrand(f.brand);
                    if (f.model) setModel(f.model);
                    if (f.serial) setSerial(f.serial);
                  }}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="ბრენდი"
                    className={`${inputClass} text-base`}
                  />
                  <input
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="მოდელი"
                    className={`${inputClass} text-base`}
                  />
                </div>
                {/* A group counted without labels (e.g. 20 chairs) has a quantity. */}
                {(card.surplus || (card.qty ?? 1) !== 1) && (
                  <label className="flex items-center gap-3 text-base">
                    <span className="text-ink-soft">
                      რაოდენობა{(card.qty ?? 1) !== 1 ? ` (რეესტრით ${card.qty})` : ''}
                    </span>
                    <input
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      inputMode="decimal"
                      className={`${inputClass} w-28 text-right text-base`}
                    />
                  </label>
                )}
                <ComboInput
                  value={responsible}
                  onChange={setResponsible}
                  options={people}
                  selectOnFocus
                  placeholder="პასუხისმგებელი პირი — აირჩიე ან ჩაწერე"
                />
                <SerialField
                  value={serial}
                  onChange={setSerial}
                  onPhoto={(f) => setPlatePhotos((p) => [...p, f])}
                />
                <ExtraFields value={extra} onChange={setExtra} />
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  placeholder="შენიშვნა (დაზიანება, დეტალები)"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={printAndSave}
                  disabled={pending || !card.name.trim()}
                  className={`flex items-center justify-center gap-2 rounded-control border-2 px-4 py-4 text-lg font-semibold disabled:opacity-50 ${labelDone ? 'border-match text-ink' : 'border-rule-strong text-ink'}`}
                >
                  🖨 სტიკერის ბეჭდვა{labelDone ? ' ✓' : ''}
                </button>
                {canPrintBluetooth() && (
                  // Checks the printer with a plain text label (no QR, no save).
                  <button
                    type="button"
                    onClick={() =>
                      printZplBluetooth(testZpl())
                        .then(() => {
                          try {
                            localStorage.setItem('zebra-ble', '1');
                          } catch {}
                          setMessage({ tone: 'info', text: '🧪 სატესტო გაიგზავნა' });
                        })
                        .catch((e: unknown) => {
                          forgetPrinter();
                          try {
                            localStorage.removeItem('zebra-ble');
                          } catch {}
                          setMessage({
                            tone: 'error',
                            text: `პრინტერთან კავშირი ვერ დამყარდა: ${e instanceof Error ? e.message : String(e)}`,
                          });
                        })
                    }
                    className="text-sm text-ink-faint underline"
                  >
                    ⚡ Bluetooth-ით პირდაპირ (ტესტი)
                  </button>
                )}
                <div className="grid grid-cols-[1fr_2fr] gap-2">
                  <button
                    type="button"
                    onClick={next}
                    className="rounded-control bg-mismatch px-3 py-4 text-base font-semibold text-white"
                  >
                    გაუქმება
                  </button>
                  <button
                    type="button"
                    onClick={() => save()}
                    disabled={pending || !card.name.trim()}
                    className="rounded-control bg-match px-4 py-4 text-lg font-semibold text-white disabled:opacity-60"
                  >
                    {pending ? '…' : '✓ შენახვა'}
                  </button>
                </div>
              </>
            )}

            {savedId && (
              <div className={editing ? 'hidden' : 'grid gap-3'}>
                <MediaUpload
                  key={savedId}
                  stocktakeId={stocktakeId}
                  locationId={locationId}
                  companyId={companyId}
                  userId={userId}
                  author={author}
                  company={company}
                  branch={branch}
                  shelf={room}
                  items={[]}
                  assetCheckId={savedId}
                  extra={`${card.invNo} · ${card.name}`.slice(0, 80)}
                  invNo={card.invNo}
                  compact
                  initialFiles={platePhotos}
                  onUploaded={() => {
                    setShots((n) => n + 1);
                    if (!aiStarted.current && savedId) {
                      aiStarted.current = true;
                      setAiCheck('busy');
                      checkAssetPhotos(stocktakeId, savedId)
                        .then(setAiCheck)
                        .catch(() => setAiCheck(null));
                    }
                  }}
                />
                {aiCheck === 'busy' && (
                  <p className="text-sm text-ink-soft">🤖 Inverse ადარებს ფოტოს რეესტრს…</p>
                )}
                {aiCheck && aiCheck !== 'busy' && aiCheck.verdict === 'match' && (
                  <p className="text-sm text-match">
                    🤖 ფოტო რეესტრს ემთხვევა{aiCheck.seen ? ` — ${aiCheck.seen}` : ''}.
                  </p>
                )}
                {aiCheck && aiCheck !== 'busy' && aiCheck.verdict === 'mismatch' && (
                  <div className="grid gap-1 rounded-control border-2 border-[#f6ad55] bg-[#fffaf0] px-3 py-2.5 text-sm text-[#9c4221]">
                    <p className="font-semibold">
                      ⚠ ფოტოზე: {aiCheck.seen || '?'} — რეესტრში: {card.name}
                    </p>
                    {aiCheck.reason && <p>{aiCheck.reason}</p>}
                    <p>
                      სტიკერი შეამოწმე. თუ ნომერი არასწორია, ჩანაწერი წაშალე და სწორი დაასკანერე.
                    </p>
                    {aiCheck.candidates.length > 0 && (
                      <p>
                        შეიძლება:{' '}
                        {aiCheck.candidates
                          .map(
                            (c) =>
                              `${c.invNo} — ${c.name.slice(0, 50)}${c.room ? ` (${c.room})` : ''}`,
                          )
                          .join('; ')}
                      </p>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={next}
                  disabled={shots === 0}
                  className="rounded-control bg-match px-4 py-4 text-lg font-semibold text-white disabled:bg-transparent disabled:text-ink-faint disabled:border-2 disabled:border-rule"
                >
                  {shots === 0 ? '📷 ჯერ ფოტო' : '✓ დასრულება — შემდეგი ნივთი'}
                </button>
              </div>
            )}
          </div>
        )}

        {message && <Alert tone={message.tone}>{message.text}</Alert>}
      </section>
      {!card && footer}
    </>
  );
}

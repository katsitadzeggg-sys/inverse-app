'use client';

import { useEffect, useState, useTransition } from 'react';
import readXlsxFile, { readSheetNames } from 'read-excel-file';
import { sheetLabel, transferDoc } from '@/lib/daily-expiry';
import {
  classify,
  needsDirection,
  readReceipts,
  readTransfers,
  type Sheet,
} from '@/lib/expiry-sheets';
import {
  deleteDailyUpload,
  listDailyUploads,
  saveDailyUpload,
  type DailyLineIn,
  type DailyUpload,
} from './actions';

const today = () => new Date().toISOString().slice(0, 10);
const dmy = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('.') : '—');

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The daily files (Giorgi, 17.12): purchases with expiry dates and transfers,
 * uploaded once a day and kept in the app; the forecast takes them from here.
 * A purchase file's branch and a transfer's from/to/date come from the file
 * name when the sheet has no such columns ("16.12.26_მელიქიშვილი",
 * "ყაზბეგი-მელიქიშვილი_15.12.2026").
 */
export default function DailyFiles({
  manager,
  onChange,
}: {
  manager: boolean;
  /** Called after an upload or a delete, so the forecast reloads what is kept. */
  onChange: () => void;
}) {
  const [uploads, setUploads] = useState<DailyUpload[] | null>(null);
  const [notReady, setNotReady] = useState<string | null>(null);
  const [log, setLog] = useState<{ ok: boolean; text: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [pending, start] = useTransition();

  const reload = () =>
    listDailyUploads().then((r) => {
      setUploads(r.uploads);
      setNotReady(r.error ?? null);
    });
  useEffect(() => {
    reload();
  }, []);

  async function add(list: FileList | null) {
    if (!list?.length) return;
    const out: { ok: boolean; text: string }[] = [];
    for (const f of Array.from(list)) {
      setBusy(`ვკითხულობ: ${f.name}…`);
      try {
        let done = false;
        for (const sh of await readSheetNames(f)) {
          const rows = (await readXlsxFile(f, { sheet: sh })) as Sheet['rows'];
          const sheet: Sheet = { name: sheetLabel(f.name, sh), rows };
          const kind = classify(sheet).kind;
          let lines: DailyLineIn[] = [];
          if (kind === 'receipts') {
            lines = readReceipts(sheet).map((r) => ({
              location: r.location,
              barcode: r.barcode,
              qty: r.qty,
              expiry: r.expiry,
              noExpiry: r.noExpiry,
              date: r.received,
            }));
          } else if (kind === 'transfers') {
            const doc = transferDoc(f.name, today());
            if (needsDirection(sheet) && (!doc.from || !doc.to)) {
              out.push({
                ok: false,
                text: `${f.name}: გადაადგილებაა, მაგრამ ვერ ვხვდები საიდან სად. ფაილს ასე დაარქვი: „ყაზბეგი-მელიქიშვილი_15.12.2026“.`,
              });
              done = true;
              break;
            }
            lines = readTransfers(sheet, doc).map((m) => ({
              from: m.from,
              to: m.to,
              barcode: m.barcode,
              qty: m.qty,
              expiry: null,
              date: m.date,
            }));
          } else continue;
          setBusy(`ვინახავ: ${f.name}…`);
          const r = await saveDailyUpload({
            kind,
            fileName: f.name,
            hash: await sha256(JSON.stringify([kind, lines])),
            lines,
          });
          const what = kind === 'receipts' ? 'შესყიდვა' : 'გადაადგილება';
          out.push(
            r.error
              ? { ok: false, text: r.error }
              : {
                  ok: true,
                  text:
                    r.status === 'same'
                      ? `${f.name}: უკვე ატვირთულია — ორჯერ არ ჩაიწერა.`
                      : `${f.name}: ${what}, ${r.lines} სტრიქონი${r.status === 'replaced' ? ' — წინა იგივე სახელის ფაილი შეიცვალა' : ''}.`,
                },
          );
          done = true;
          break;
        }
        if (!done)
          out.push({
            ok: false,
            text: `${f.name}: შესყიდვა ან გადაადგილება ვერ ვიცანი. ნაშთი ქვემოთ, „ფაილების არჩევით“ ატვირთე.`,
          });
      } catch {
        out.push({ ok: false, text: `${f.name}: ვერ წავიკითხე.` });
      }
    }
    setBusy(null);
    setLog(out);
    await reload();
    onChange();
  }

  function remove(u: DailyUpload) {
    start(async () => {
      const r = await deleteDailyUpload(u.id);
      if (r.error) setLog([{ ok: false, text: r.error }]);
      await reload();
      onChange();
    });
  }

  const shown = all ? (uploads ?? []) : (uploads ?? []).slice(0, 10);

  return (
    <section className="grid gap-3 rounded-2xl border-2 border-[#1f7a4d]/30 bg-paper-sunk p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <b className="text-base">📥 დღის ფაილები — შესყიდვა და გადაადგილება</b>
        {manager && !notReady && (
          <label className="cursor-pointer rounded-full bg-[#1f7a4d] px-4 py-2 font-semibold text-white hover:bg-[#155c39]">
            {busy ?? 'ატვირთვა (.xlsx)'}
            <input
              type="file"
              accept=".xlsx"
              multiple
              className="hidden"
              disabled={!!busy}
              onChange={(e) => {
                add(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        )}
      </div>
      <p className="text-ink-soft">
        ყოველდღე ატვირთე მეილით მოსული შესყიდვა და გადაადგილება — აპი ინახავს. ნაშთს (კვირაში
        1–2-ჯერ) ქვემოთ ატვირთავ და „გამოთვლა“ შენახულ ფაილებს თვითონ აიღებს. ფილიალს ფაილის
        სახელიდან ვიღებ: „16.12.26_მელიქიშვილი“, „ყაზბეგი-მელიქიშვილი_15.12.2026“.
      </p>
      {notReady && <p className="text-mismatch">{notReady}</p>}
      {log.map((l, i) => (
        <p key={i} className={l.ok ? 'text-match' : 'text-mismatch'}>
          {l.ok ? '✓' : '✗'} {l.text}
        </p>
      ))}
      {uploads && uploads.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead className="text-left text-xs text-ink-soft">
              <tr>
                <th className="px-2 py-1">თარიღი</th>
                <th className="px-2 py-1">რა</th>
                <th className="px-2 py-1">ფილიალი</th>
                <th className="px-2 py-1 text-right">სტრ.</th>
                <th className="px-2 py-1">ფაილი</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id} className="border-t border-rule/60">
                  <td className="px-2 py-1 tabular-nums">{dmy(u.movedOn)}</td>
                  <td className="px-2 py-1">
                    {u.kind === 'receipts' ? '🛒 შესყიდვა' : '🔁 გადაადგილება'}
                  </td>
                  <td className="px-2 py-1">
                    {u.kind === 'receipts' ? u.location : `${u.from} → ${u.to}`}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">{u.lines}</td>
                  <td className="max-w-[220px] truncate px-2 py-1 text-ink-faint">{u.fileName}</td>
                  <td className="px-2 py-1 text-right">
                    {manager && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => {
                          if (confirm(`ამოვიღო „${u.fileName}“?`)) remove(u);
                        }}
                        className="text-xs text-ink-faint underline"
                      >
                        ამოღება
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {uploads.length > 10 && (
            <button type="button" className="mt-1 text-xs underline" onClick={() => setAll(!all)}>
              {all ? 'ნაკლები' : `ყველა (${uploads.length})`}
            </button>
          )}
        </div>
      )}
      {uploads && !uploads.length && !notReady && (
        <p className="text-ink-faint">ჯერ არაფერია ატვირთული.</p>
      )}
    </section>
  );
}

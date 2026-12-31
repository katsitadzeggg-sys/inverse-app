'use client';

/**
 * Offline outbox for the counter's phone.
 *
 * In a basement or a warehouse there is often no signal. Whatever the counter
 * saves then — an asset record, its photos and videos — goes into IndexedDB on
 * the phone and is sent, in order, as soon as the connection is back (or the
 * app is opened again). An asset saved offline gets a temporary id
 * ("local:…"); its photos wait for the real id before they are attached.
 *
 * The register of a stocktake is kept here too, so labels can still be
 * looked up with no connection.
 */

import { createClient } from '@/lib/supabase/client';
import { resumableUpload } from '@/lib/resumable-upload';
import { saveAssetCheck } from '@/app/(count)/count/assets-actions';
import { addEntry, type EntryInput, type ProductHit } from '@/app/(count)/count/actions';
import type { AssetHit } from '@/app/(count)/count/assets-actions';
import { isTemporary, oneAtATime } from '@/lib/outbox-rules';
import { report } from '@/lib/report';

type AssetInput = Parameters<typeof saveAssetCheck>[2];

export type CheckJob = {
  key: string; // "local:<uuid>" — the temporary record id
  type: 'check';
  stocktakeId: string;
  locationId: string;
  input: AssetInput;
  at: number;
};

export type MediaJob = {
  key: string;
  type: 'media';
  checkId: string; // real id, or the "local:" id of a check still waiting
  path: string;
  posterPath: string | null;
  blob: Blob;
  poster: Blob | null;
  contentType: string;
  row: Record<string, unknown>; // stocktake_media row, minus asset_check_id
  at: number;
};

/** Stock: a counted line saved with no connection. */
export type EntryJob = {
  key: string;
  type: 'entry';
  stocktakeId: string;
  locationId: string;
  input: EntryInput;
  /** What the counter saw: the product and its code, for the list of refused lines. */
  label?: string;
  /** The line's photo, not sent yet; goes to input.newPhoto before the line. */
  photo?: Blob;
  /** Its further photos, in the order of input.morePhotos. */
  more?: Blob[];
  at: number;
};

/**
 * `refused`: the server said no (a closed stocktake, a frozen item). The job is
 * kept with the reason until the counter sends it again or removes it — it used
 * to be dropped without a word (23.12).
 */
export type Job = (CheckJob | MediaJob | EntryJob) & { refused?: string };

const DB = 'inverse-outbox';
const JOBS = 'jobs';
const IDS = 'ids'; // "local:…" → real record id
const REG = 'register'; // stocktake id → AssetHit[]

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore(JOBS, { keyPath: 'key' });
      db.createObjectStore(IDS);
      db.createObjectStore(REG);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? (req.result as T) : undefined);
    t.onerror = () => reject(t.error);
  });
}

const listeners = new Set<() => void>();
function changed() {
  for (const l of listeners) l();
}

/** Re-render on queue changes (pending count, syncing). */
export function onOutbox(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export async function pendingJobs(): Promise<Job[]> {
  try {
    const all = (await tx<Job[]>(JOBS, 'readonly', (s) => s.getAll())) ?? [];
    return all.sort((a, b) => a.at - b.at);
  } catch {
    return [];
  }
}

/** Assets saved offline in this room and not yet sent. */
export async function pendingInRoom(locationId: string): Promise<number> {
  return (await pendingJobs()).filter((j) => j.type === 'check' && j.locationId === locationId)
    .length;
}

/** A failure that means "no connection" rather than a refusal from the server. */
export function isOffline(e?: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg =
    e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e ?? '');
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed|internet connection/i.test(
    msg,
  );
}

export async function queueCheck(
  stocktakeId: string,
  locationId: string,
  input: AssetInput,
): Promise<string> {
  const key = `local:${crypto.randomUUID()}`;
  await tx(JOBS, 'readwrite', (s) =>
    s.put({
      key,
      type: 'check',
      stocktakeId,
      locationId,
      input,
      at: Date.now(),
    } satisfies CheckJob),
  );
  changed();
  return key;
}

export async function queueEntry(
  stocktakeId: string,
  locationId: string,
  input: EntryInput,
  label?: string,
  photo?: Blob,
  more?: Blob[],
): Promise<void> {
  await tx(JOBS, 'readwrite', (s) =>
    s.put({
      key: `entry:${crypto.randomUUID()}`,
      type: 'entry',
      stocktakeId,
      locationId,
      input,
      label,
      photo,
      more,
      at: Date.now(),
    } satisfies EntryJob),
  );
  changed();
}

/** Stock lines of this shelf waiting to be sent (product → qty), for "already counted". */
export async function pendingEntries(locationId: string): Promise<EntryJob[]> {
  return (await pendingJobs()).filter(
    (j): j is EntryJob => j.type === 'entry' && j.locationId === locationId,
  );
}

/** The product list, kept on the phone for lookups without a connection. */
export async function keepCatalog(rows: ProductHit[]): Promise<void> {
  try {
    await tx(REG, 'readwrite', (s) => s.put(rows, 'products'));
    await tx(REG, 'readwrite', (s) => s.put(Date.now(), 'products-at'));
  } catch {}
}

/** How old the kept list may be before a shelf asks for a new one. */
const CATALOG_MS = 2 * 60 * 60 * 1000;

/**
 * The product list for this shelf: the phone's own copy at once, and a fresh
 * one only when that is over two hours old — it used to come down whole (12 000
 * products) for every shelf opened. A product missing in it is still found
 * online when scanned.
 */
export async function catalogNow(show: (rows: ProductHit[]) => void): Promise<void> {
  const kept = await storedCatalog();
  if (kept.length) show(kept);
  const at = Number(
    (await tx<number>(REG, 'readonly', (s) => s.get('products-at')).catch(() => 0)) ?? 0,
  );
  if (kept.length && Date.now() - at < CATALOG_MS) return;
  const res = await fetch('/api/catalog').catch(() => null);
  if (!res?.ok || !res.headers.get('content-type')?.includes('json')) return;
  const rows = (await res.json()) as ProductHit[];
  show(rows);
  await keepCatalog(rows);
}

export async function storedCatalog(): Promise<ProductHit[]> {
  try {
    return ((await tx<ProductHit[]>(REG, 'readonly', (s) => s.get('products'))) ??
      []) as ProductHit[];
  } catch {
    return [];
  }
}

export async function queueMedia(job: Omit<MediaJob, 'key' | 'type' | 'at'>): Promise<void> {
  await tx(JOBS, 'readwrite', (s) =>
    s.put({
      ...job,
      key: `media:${crypto.randomUUID()}`,
      type: 'media',
      at: Date.now(),
    } satisfies MediaJob),
  );
  changed();
}

/** The register, kept on the phone for lookups without a connection. */
export async function keepRegister(stocktakeId: string, rows: AssetHit[]): Promise<void> {
  try {
    await tx(REG, 'readwrite', (s) => s.put(rows, stocktakeId));
  } catch {}
}

export async function storedRegister(stocktakeId: string): Promise<AssetHit[]> {
  try {
    return ((await tx<AssetHit[]>(REG, 'readonly', (s) => s.get(stocktakeId))) ?? []) as AssetHit[];
  } catch {
    return [];
  }
}

let syncing = false;
export const isSyncing = () => syncing;

/** Jobs the server refused: they need the counter. */
export async function refusedJobs(): Promise<Job[]> {
  return (await pendingJobs()).filter((j) => j.refused);
}

/** "Send again": the refused jobs go back into the queue. */
export async function retryRefused(): Promise<void> {
  for (const j of await refusedJobs()) {
    const again = { ...j };
    delete again.refused;
    await tx(JOBS, 'readwrite', (s) => s.put(again));
  }
  changed();
  await flushOutbox();
}

/** The counter decided this one is not needed. */
export async function removeJob(key: string): Promise<void> {
  await tx(JOBS, 'readwrite', (s) => s.delete(key));
  changed();
}

/** Keeps a refused job with the reason; a passing trouble stops the run instead. */
async function refuse(job: Job, reason: string): Promise<void> {
  if (isTemporary(reason)) throw new Error(reason);
  console.warn('outbox: refused', job.type, reason);
  report(`Not saved (${job.type})`, reason);
  await tx(JOBS, 'readwrite', (s) => s.put({ ...job, refused: reason }));
  changed();
}

/** Sends everything waiting, oldest first. Stops at the first network failure. */
export const flushOutbox = oneAtATime(async () => {
  const jobs = await pendingJobs();
  if (!jobs.length || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  syncing = true;
  changed();
  const supabase = createClient();
  try {
    for (const job of jobs) {
      if (job.refused) continue;
      if (job.type === 'entry') {
        const files: [string | null | undefined, Blob | undefined][] = [
          [job.input.newPhoto, job.photo],
          ...(job.more ?? []).map((b, i): [string | undefined, Blob] => [
            job.input.morePhotos?.[i],
            b,
          ]),
        ];
        let failed: string | null = null;
        for (const [path, blob] of files) {
          if (!path || !blob) continue;
          const { error } = await supabase.storage
            .from('stocktake-media')
            .upload(path, blob, { contentType: 'image/jpeg' });
          // Already there: an earlier try got this far.
          if (error && !/exists|duplicate/i.test(error.message)) {
            if (isOffline(error)) throw error;
            failed = error.message;
            break;
          }
        }
        if (failed) {
          await refuse(job, failed);
          continue;
        }
        const res = await addEntry(job.stocktakeId, job.locationId, job.input);
        if (res.error) {
          await refuse(job, res.error);
          continue;
        }
      } else if (job.type === 'check') {
        const res = await saveAssetCheck(job.stocktakeId, job.locationId, job.input);
        if (res.error || !res.id) {
          await refuse(job, res.error ?? 'ჩანაწერი ვერ შეინახა.');
          continue;
        }
        await tx(IDS, 'readwrite', (s) => s.put(res.id, job.key));
      } else {
        let checkId: string | null = job.checkId || null; // '' = shelf photo, no asset
        if (checkId?.startsWith('local:')) {
          checkId =
            ((await tx<string>(IDS, 'readonly', (s) => s.get(job.checkId))) as
              string | undefined) ?? null;
          if (!checkId) continue; // its record has not gone through yet
        }
        if (job.blob.size > 6 * 1048576) {
          await resumableUpload(
            supabase,
            'stocktake-media',
            job.path,
            new File([job.blob], job.path.split('/').pop()!, { type: job.contentType }),
            () => {},
          );
        } else {
          const { error } = await supabase.storage
            .from('stocktake-media')
            .upload(job.path, job.blob, { contentType: job.contentType });
          // Already there: an earlier try got this far.
          if (error && !/exists|duplicate/i.test(error.message)) {
            if (isOffline(error)) throw error;
            await refuse(job, error.message);
            continue;
          }
        }
        let posterPath = job.posterPath;
        if (job.poster && posterPath) {
          const { error } = await supabase.storage
            .from('stocktake-media')
            .upload(posterPath, job.poster, { contentType: 'image/jpeg' });
          if (error && !/exists|duplicate/i.test(error.message)) posterPath = null;
        }
        const { error: rowErr } = await supabase
          .from('stocktake_media')
          .insert({ ...job.row, poster_path: posterPath, asset_check_id: checkId });
        if (rowErr) {
          if (isOffline(rowErr)) throw rowErr;
          await refuse(job, rowErr.message);
          continue;
        }
      }
      await tx(JOBS, 'readwrite', (s) => s.delete(job.key));
      changed();
    }
  } catch (e) {
    console.warn('outbox: stopped', e);
    if (!isOffline(e)) report('Sending stopped', e);
  } finally {
    syncing = false;
    changed();
  }
});

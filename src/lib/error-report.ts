/**
 * What an error report may carry out of the app (Sentry, EU): where the code
 * broke, on which page and on what phone. Everything else is left out here, so
 * no product, quantity, photo, name or client leaves with it.
 */

/** Text of an error without what could name a product, a person or a record. */
export function cleanText(text: string): string {
  return text
    .replace(/https?:\/\/[^\s"'<>)]+/g, (u) => cleanUrl(u))
    .replace(/[^\s@"']+@[^\s@"']+\.[a-z]+/gi, '[mail]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
    .replace(/"[^"]*"|“[^”]*”|„[^“”]*[“”]/g, '"…"')
    .replace(/[^\x00-\x7F]+(?:[\s\d.,/-]*[^\x00-\x7F]+)*/g, '…')
    .replace(/\d{4,}/g, '#')
    .slice(0, 300);
}

/** A page's address without its ids and without what follows "?" or "#". */
export function cleanUrl(url: string): string {
  return url
    .replace(/[?#].*$/, '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
    .replace(/%[0-9a-f]{2}|[^\x00-\x7F]/gi, '')
    .replace(/\d{4,}/g, '#');
}

type Frame = {
  filename?: string;
  abs_path?: string;
  function?: string;
  module?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
};
type Report = {
  exception?: {
    values?: {
      type?: string;
      value?: string;
      mechanism?: { type?: string; handled?: boolean };
      stacktrace?: { frames?: Frame[] };
    }[];
  };
  message?: string;
  transaction?: string;
  request?: { url?: string; method?: string; headers?: Record<string, string> };
  contexts?: Record<string, unknown>;
  [key: string]: unknown;
};

/** Fields that describe the program, not what was in it. */
const KEEP = [
  'event_id',
  'timestamp',
  'platform',
  'level',
  'environment',
  'release',
  'sdk',
  'debug_meta',
  'type',
] as const;
const PHONE = ['browser', 'os', 'device', 'runtime'];

/** A new report made only of the fields listed here: a field nobody listed stays home. */
export function cleanReport(event: Report): Report {
  const out: Report = {};
  for (const k of KEEP) if (event[k] !== undefined) out[k] = event[k];
  if (event.message) out.message = cleanText(event.message);
  if (event.transaction) out.transaction = cleanUrl(event.transaction);
  if (event.request) {
    const agent = event.request.headers?.['User-Agent'] ?? event.request.headers?.['user-agent'];
    out.request = {
      ...(event.request.url && { url: cleanUrl(event.request.url) }),
      ...(event.request.method && { method: event.request.method }),
      ...(agent && { headers: { 'User-Agent': agent } }),
    };
  }
  const phone = Object.entries(event.contexts ?? {}).filter(([k]) => PHONE.includes(k));
  if (phone.length) out.contexts = Object.fromEntries(phone);
  if (event.exception?.values)
    out.exception = {
      values: event.exception.values.map((v) => ({
        type: v.type,
        value: v.value && cleanText(v.value),
        ...(v.mechanism && {
          mechanism: { type: v.mechanism.type, handled: v.mechanism.handled },
        }),
        ...(v.stacktrace && {
          stacktrace: {
            frames: v.stacktrace.frames?.map((f) => ({
              filename: f.filename && cleanUrl(f.filename),
              abs_path: f.abs_path && cleanUrl(f.abs_path),
              function: f.function,
              module: f.module,
              lineno: f.lineno,
              colno: f.colno,
              in_app: f.in_app,
            })),
          },
        }),
      })),
    };
  return out;
}

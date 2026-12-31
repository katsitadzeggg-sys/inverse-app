/**
 * A failure the app itself caught and showed as a sentence (the camera did not
 * open, a line was not saved): nobody else would hear of it. What is sent is
 * decided in error-report.ts; before the reporter is ready, or where it is
 * off, nothing happens.
 */
type Sink = (error: Error) => void;
let sink: Sink | null = null;
export const setReportSink = (s: Sink) => (sink = s);

export function report(where: string, cause?: unknown): void {
  const c = cause as { name?: unknown; message?: unknown } | string | null | undefined;
  const text =
    typeof c === 'string'
      ? c
      : [c?.name, c?.message].filter((x) => typeof x === 'string' && x).join(': ');
  try {
    sink?.(new Error(text ? `${where}: ${text}` : where));
  } catch {
    // Reporting must never be the thing that breaks a count.
  }
}

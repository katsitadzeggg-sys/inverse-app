import type { ErrorEvent, EventHint } from '@sentry/browser';
import { cleanReport } from './error-report';

// A warehouse without signal is not a fault, and the outbox waits for it.
const NOT_A_FAULT =
  /failed to fetch|load failed|networkerror|network request failed|fetch failed|internet connection|ResizeObserver loop|NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR/i;

/** Errors only, no tracing, recording or logs: nothing runs while all is well. */
export const sentryOptions = {
  // Public by design: it can only receive reports (EU region).
  dsn:
    process.env.NEXT_PUBLIC_REPORT_TEST ||
    'https://34b120dc7355ad770e0962138b27f6de@o4512693569716224.ingest.de.sentry.io/4512693591998544',
  sendClientReports: false,
  maxBreadcrumbs: 0,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    hostName: false,
    stackFrameVariables: false,
    frameContextLines: 0,
  },
  beforeSend: (event: ErrorEvent, hint: EventHint) => {
    if (event.exception?.values?.some((v) => NOT_A_FAULT.test(v.value ?? ''))) return null;
    // No attachments, whatever added them.
    hint.attachments = [];
    // Which kind of phone and browser: no address, no name.
    const request = { ...event.request, headers: { 'User-Agent': navigator.userAgent } };
    return cleanReport({ ...event, request } as never) as unknown as ErrorEvent;
  },
};

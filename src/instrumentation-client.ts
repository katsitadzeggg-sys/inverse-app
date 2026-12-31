import * as Sentry from '@sentry/browser';
import { setReportSink } from '@/lib/report';
import { sentryOptions } from '@/lib/sentry-options';

const live = location.hostname === 'app.inverse.ge';
if (live || process.env.NEXT_PUBLIC_REPORT_TEST) {
  try {
    Sentry.init({
      ...sentryOptions,
      environment: live ? 'production' : 'test',
      // Only what catches an error; none of the parts that watch clicks,
      // requests or the screen.
      defaultIntegrations: false,
      integrations: [
        Sentry.globalHandlersIntegration(),
        Sentry.linkedErrorsIntegration(),
        Sentry.dedupeIntegration(),
        Sentry.httpContextIntegration(),
      ],
    });
    setReportSink((e) => Sentry.captureException(e));
  } catch {
    // The app opens with or without the reporter.
  }
}

'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/browser';

/** The whole page broke: a plain sentence and one button, and the error is reported. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <html lang="ka-GE">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeContent: 'center',
          justifyItems: 'center',
          gap: 16,
          padding: 24,
          fontFamily: 'system-ui, sans-serif',
          textAlign: 'center',
          background: '#f4f6f5',
          color: '#17231d',
        }}
      >
        <title>Inverse</title>
        <h1 style={{ fontSize: 22, margin: 0 }}>გვერდი ვერ გაიხსნა</h1>
        <p style={{ margin: 0 }}>უკვე შენახული ჩანაწერები არ იკარგება. სცადეთ თავიდან.</p>
        <button
          type="button"
          onClick={() => retry()}
          style={{
            border: 0,
            borderRadius: 12,
            padding: '14px 24px',
            fontSize: 17,
            background: '#17603a',
            color: '#fff',
          }}
        >
          თავიდან ცდა
        </button>
      </body>
    </html>
  );
}

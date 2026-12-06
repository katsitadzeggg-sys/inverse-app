import { NextResponse } from 'next/server';

/**
 * Digital Asset Links for the Android app (Google Play, Trusted Web
 * Activity): tells Android that app.inverse.ge and the Play app belong
 * together, so the app opens full screen without a browser bar.
 *
 * The signing certificate's SHA-256 fingerprint comes from Play Console
 * (Setup → App signing) once the app exists there; it is public, not a
 * secret. Set ANDROID_CERT_SHA256 in Vercel (several: comma-separated).
 * Until then the file is an empty list, which changes nothing.
 */
export function GET() {
  const prints = (process.env.ANDROID_CERT_SHA256 ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const body = prints.length
    ? [
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: process.env.ANDROID_PACKAGE ?? 'ge.inverse.app',
            sha256_cert_fingerprints: prints,
          },
        },
      ]
    : [];
  return NextResponse.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}

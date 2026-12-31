import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from '@/lib/env';

// Only the sign-in screens and the health check are open; the rest needs a session.
// /me/{token}: the „ჩემთანაა“ link — the token itself is the access (0086).
// The nightly billing job and the bank's callback prove themselves (0118).
const PUBLIC_PATHS = [
  '/login',
  '/auth',
  '/api/keepalive',
  '/api/billing-job',
  '/api/bog/callback',
  '/me',
];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/** Refreshes the auth cookie and gates the app routes behind a session. */
export async function updateSession(request: NextRequest) {
  // A deployment without Supabase still serves its public pages; the signed-in
  // routes send visitors to /login, which explains what is missing.
  if (!isSupabaseConfigured()) {
    if (isPublic(request.nextUrl.pathname)) return NextResponse.next({ request });
    const redirect = request.nextUrl.clone();
    redirect.pathname = '/login';
    redirect.search = '';
    return NextResponse.redirect(redirect);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getClaims() refreshes an expired token and verifies its signature (with
  // Supabase's public keys, or by asking Supabase); the cookie alone is not trusted.
  const { data: claims } = await supabase.auth.getClaims();
  const user = claims?.claims?.sub ? { id: claims.claims.sub } : null;

  const { pathname } = request.nextUrl;

  if (!user && !isPublic(pathname)) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = '/login';
    redirect.searchParams.set('next', pathname);
    return NextResponse.redirect(redirect);
  }

  if (user && pathname === '/login') {
    const redirect = request.nextUrl.clone();
    redirect.pathname = '/count';
    redirect.search = '';
    return NextResponse.redirect(redirect);
  }

  return response;
}

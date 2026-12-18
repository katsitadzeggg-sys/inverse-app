import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

/**
 * app.inverse.ge itself: on a phone the counting screen, on a computer the
 * manager's dashboard (its layout sends counters back to /count).
 */
export default async function RootPage() {
  const ua = (await headers()).get('user-agent') ?? '';
  redirect(/Mobi|Android|iPhone|iPad/i.test(ua) ? '/count' : '/manage');
}

'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Loading from './loading';

/**
 * A manager opened the counter app: on to the manager module, with the
 * spinner on the screen meanwhile. A server redirect from inside the streamed
 * page left it empty until /manage was ready (Giorgi, 18.12).
 */
export default function ToManage() {
  const router = useRouter();
  useEffect(() => router.replace('/manage'), [router]);
  return <Loading />;
}

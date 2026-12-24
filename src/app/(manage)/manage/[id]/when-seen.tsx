'use client';

import { useEffect, useRef, useState } from 'react';

/** Holds the place of something heavy and draws it once it is scrolled near. */
export default function WhenSeen({
  height,
  children,
}: {
  height: number;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new IntersectionObserver(
      (e) => {
        if (e.some((x) => x.isIntersecting)) {
          setSeen(true);
          o.disconnect();
        }
      },
      { rootMargin: '400px' },
    );
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return seen ? <>{children}</> : <div ref={ref} style={{ height }} />;
}

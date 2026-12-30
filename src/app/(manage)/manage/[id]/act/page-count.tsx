'use client';

import { useEffect, useState } from 'react';

/** A4 upright less the 8 mm margins of `@page act-tall`, in CSS pixels. */
const W = (194 / 25.4) * 96;
const H = (281 / 25.4) * 96;

/** In the hidden copy the print rules always hold. */
function asPrinted(rules: CSSRuleList) {
  for (const r of rules) {
    // Not `instanceof`: the copy lives in a frame with classes of its own.
    if ('media' in r && /\bprint\b/.test((r as CSSMediaRule).media.mediaText))
      (r as CSSMediaRule).media.mediaText = 'all';
    if ('cssRules' in r) asPrinted((r as CSSGroupingRule).cssRules);
  }
}

/**
 * How many sheets the act takes when printed. The browser does not say it, so
 * a hidden copy is laid out in columns the size of a page: they break exactly
 * where the pages do.
 */
async function countPages(): Promise<number | null> {
  const act = document.getElementById('stock-act');
  if (!act) return null;
  await document.fonts.ready;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${W}px;height:${H}px;border:0;visibility:hidden`;
  document.body.append(frame);
  try {
    const doc = frame.contentDocument!;
    doc.documentElement.className = document.documentElement.className;
    doc.body.className = document.body.className;
    const loads: Promise<unknown>[] = [];
    for (const s of document.querySelectorAll('link[rel="stylesheet"], style')) {
      const c = doc.importNode(s, true) as HTMLElement;
      if (c.tagName === 'LINK')
        loads.push(new Promise((ok) => ((c.onload = ok), (c.onerror = ok))));
      doc.head.append(c);
    }
    await Promise.all(loads);
    for (const s of doc.styleSheets) asPrinted(s.cssRules);
    const pages = doc.createElement('div');
    pages.style.cssText = `width:${W}px;height:${H}px;column-width:${W}px;column-gap:0;column-fill:auto`;
    const root = doc.createElement('div');
    root.setAttribute('data-manage-root', '');
    root.append(doc.importNode(act, true));
    pages.append(root);
    doc.body.style.margin = '0';
    doc.body.append(pages);
    await doc.fonts.ready;
    // On paper the column names stand on every page; columns do not repeat them.
    const head = pages.querySelector<HTMLElement>('thead');
    if (head) {
      const h = head.offsetHeight;
      // Without its names the table would share out the width anew: keep it.
      const table = head.closest('table')!;
      const widths = [...head.querySelectorAll('th')].map((c) => c.getBoundingClientRect().width);
      const cols = doc.createElement('colgroup');
      for (const w of widths)
        cols.append(Object.assign(doc.createElement('col'), { width: `${w}` }));
      table.prepend(cols);
      table.style.tableLayout = 'fixed';
      head.style.display = 'none';
      pages.style.height = `${H - h}px`;
    }
    return Math.max(1, Math.round(pages.scrollWidth / W));
  } finally {
    frame.remove();
  }
}

export default function PageCount({ of }: { of: string }) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let on = true;
    countPages().then(
      (v) => on && setN(v),
      () => {},
    );
    return () => {
      on = false;
    };
    // `of`: what the act now holds; another list or other names are counted again.
  }, [of]);
  return <b data-pages>{n ?? '____'}</b>;
}

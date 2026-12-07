'use client';

import { useState, useTransition } from 'react';
import { createSelfLink, revokeSelfLink } from './self-check-actions';

export default function SelfCheckRow({
  stocktakeId,
  responsible,
  total,
  link,
}: {
  stocktakeId: string;
  responsible: string;
  total: number;
  link: { id: string; url: string; here: number; notHere: number } | null;
}) {
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const btn = 'rounded-control border border-rule-strong px-3 py-1 text-sm disabled:opacity-50';
  return (
    <tr className="border-b border-rule/50 align-top">
      <td className="py-2 pr-2 font-medium">{responsible}</td>
      <td className="px-2 py-2 tabular-nums">{total}</td>
      <td className="px-2 py-2 tabular-nums">
        {link ? (
          <>
            <span className="text-match">✓ {link.here}</span>
            {link.notHere > 0 && <span className="ml-2 text-mismatch">✗ {link.notHere}</span>}
            <span className="ml-2 text-ink-faint">
              ? {Math.max(0, total - link.here - link.notHere)}
            </span>
          </>
        ) : (
          <span className="text-ink-faint">—</span>
        )}
      </td>
      <td className="py-2 pl-2">
        <div className="flex flex-wrap gap-1.5">
          {link ? (
            <>
              <button
                type="button"
                className={btn}
                onClick={async () => {
                  await navigator.clipboard.writeText(link.url);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? '✓ დაკოპირდა' : '🔗 ბმულის კოპირება'}
              </button>
              <a
                className={btn}
                href={`https://wa.me/?text=${encodeURIComponent(`გთხოვთ, მონიშნოთ თქვენზე რიცხული ნივთები: ${link.url}`)}`}
                target="_blank"
                rel="noreferrer"
              >
                WhatsApp
              </a>
              <button
                type="button"
                disabled={pending}
                className={`${btn} text-ink-faint`}
                onClick={() => start(() => revokeSelfLink(stocktakeId, link.id))}
              >
                გაუქმება
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={pending}
              className={btn}
              onClick={() => start(() => createSelfLink(stocktakeId, responsible))}
            >
              ➕ ბმულის შექმნა
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

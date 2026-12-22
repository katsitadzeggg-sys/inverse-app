'use client';

export default function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-control bg-[#1f7a4d] px-4 py-2 text-sm font-semibold text-white"
    >
      🖨 ბეჭდვა / PDF
    </button>
  );
}

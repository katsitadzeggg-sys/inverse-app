import Link from 'next/link';

/** Under "close the open shelf first": one tap to that shelf. */
export default function OpenShelfLink({ open }: { open?: { href: string; code: string } }) {
  if (!open) return null;
  return (
    <Link
      href={open.href}
      prefetch={false}
      className="block w-full rounded-control bg-review px-4 py-3 text-center text-base font-semibold text-paper"
    >
      🔓 გადადი {open.code}-ზე და დახურე →
    </Link>
  );
}

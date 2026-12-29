type Form = { id: string; form_kind?: string | null; created_at: string };

/**
 * Which re-check of its warehouse this is: 1 for the oldest, 2 for the next.
 * Null when there is only one, or the form is not a re-check.
 */
export function reviewNumber(forms: Form[], id: string): number | null {
  const reviews = forms
    .filter((f) => f.form_kind === 'review')
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const i = reviews.findIndex((f) => f.id === id);
  return i < 0 || reviews.length < 2 ? null : i + 1;
}

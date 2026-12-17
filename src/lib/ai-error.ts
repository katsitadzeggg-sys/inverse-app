type Feature = 'check' | 'identify' | 'assistant';

const NAME: Record<Feature, string> = {
  check: 'Inverse შემოწმება',
  identify: 'Inverse ამოცნობა',
  assistant: 'Inverse ასისტენტი',
};

/**
 * What a person sees when the vision model or the assistant cannot answer:
 * a plain sentence, never the provider's raw text. The cause (an expired key,
 * no credit, an overload) goes to the server log, where it can be noticed.
 */
export function aiUnavailable(feature: Feature, cause: unknown, manager: boolean): string {
  const status = (cause as { status?: unknown } | null)?.status;
  const text = cause instanceof Error ? cause.message : String(cause);
  console.error(
    `[inverse-ai] ${feature} failed${typeof status === 'number' ? ` (${status})` : ''}: ${text.slice(0, 300)}`,
  );
  return `${NAME[feature]} დროებით მიუწვდომელია. ${
    manager ? 'სცადეთ მოგვიანებით.' : 'მიმართეთ მენეჯერს.'
  }`;
}

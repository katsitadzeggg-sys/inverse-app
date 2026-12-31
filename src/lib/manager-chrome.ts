import { hasPhotoTest } from '@/lib/features';
import { createClient } from '@/lib/supabase/server';
import type { Session } from '@/lib/session';
import type { Note } from '@/components/manage-topbar';

const ROLE: Record<string, string> = { owner: 'მფლობელი', admin: 'მენეჯერი' };

/**
 * What the manager's side menu and top bar show: used by the manager module
 * and, on a computer, by the counting screens. RLS: own company only.
 */
export async function loadManagerChrome({ userId, profile, company }: Session) {
  const supabase = await createClient();
  const [{ data: platformAdmin }, { count: open }, { data: notes }, { data: reads }] =
    await Promise.all([
      supabase.rpc('is_platform_admin'),
      supabase
        .from('stocktakes')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'open')
        .is('archived_at', null),
      supabase
        .from('app_notifications')
        .select('id, kind, title, body, link, created_at')
        .order('created_at', { ascending: false })
        .limit(20),
      supabase.from('app_notification_reads').select('notification_id').eq('user_id', userId),
    ]);
  const read = new Set((reads ?? []).map((r) => r.notification_id as string));
  const list: Note[] = (notes ?? []).map((n) => ({
    ...(n as Omit<Note, 'read'>),
    read: read.has(n.id),
  }));
  const who = profile.full_name ?? profile.email;
  return {
    platform: !!platformAdmin,
    property: !!company.property_on,
    photos: hasPhotoTest(company.id),
    open: open ?? 0,
    notes: list,
    person: {
      name: who,
      sub: `${company.name} · ${ROLE[profile.role] ?? profile.role}`,
      email: profile.email,
      initials: who
        .split(/[\s@.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]!.toUpperCase())
        .join(''),
    },
  };
}

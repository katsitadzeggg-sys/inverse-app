'use server';

import { appUrlFrom } from '@/lib/app-url';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { headers } from 'next/headers';
import { requireSession } from '@/lib/session';
import { sendMail } from '@/lib/mail';

export type InviteState = { error?: string; notice?: string; mailed?: boolean };

const ROLES = new Set(['member', 'admin']);

/** Owner/admin invites a counter (member) or manager (admin) by email. */
export async function inviteMember(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const { userId, profile, company } = await requireSession();
  if (profile.role !== 'owner' && profile.role !== 'admin')
    return { error: 'მოწვევა მხოლოდ მენეჯერს შეუძლია.' };

  const email = String(formData.get('email') ?? '')
    .trim()
    .toLowerCase();
  const role = String(formData.get('role') ?? 'member');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'მეილი არასწორია.' };
  if (!ROLES.has(role)) return { error: 'როლი აირჩიე.' };
  if (role === 'admin' && profile.role !== 'owner')
    return { error: 'მენეჯერის მოწვევა მხოლოდ მფლობელს შეუძლია.' };

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from('user_profiles')
    .select('id, disabled_at')
    .eq('email', email)
    .maybeSingle<{ id: string; disabled_at: string | null }>();
  if (existing && !existing.disabled_at) return { error: 'ეს ადამიანი უკვე გუნდშია.' };

  // Replace an older open invite for the same email.
  await supabase.from('company_invites').delete().eq('email', email).is('accepted_at', null);
  const all = ['stock', 'expiry', 'assets'];
  const modules =
    role === 'admin'
      ? all
      : formData
          .getAll('modules')
          .map(String)
          .filter((m) => all.includes(m));
  if (!modules.length) return { error: 'აღწერის თანამშრომელს ერთი მოდული მაინც მოუნიშნე.' };
  const { error } = await supabase
    .from('company_invites')
    .insert({ company_id: company.id, email, role, modules, invited_by: userId });
  if (error) return { error: error.message };

  // The invitation goes out from the company's own mailbox when it is set up.
  const h = await headers();
  const appUrl = appUrlFrom(h);
  const what = role === 'admin' ? 'მენეჯერად' : 'აღწერის თანამშრომლად';
  const text = `გამარჯობა!\n\n${company.name}-ში ${what} დაგამატეს.\n\nგახსენი ${appUrl}/login და დარეგისტრირდი ამ მეილით: ${email}\n\nInverse`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a;line-height:1.6">
<p>გამარჯობა!</p>
<p><b>${company.name}</b>-ში ${what} დაგამატეს.</p>
<p><a href="${appUrl}/login" style="display:inline-block;background:#38bdf8;color:#0f172a;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">შესვლა და რეგისტრაცია</a></p>
<p>დარეგისტრირდი <b>ამ მეილით</b>: ${email}</p>
<p style="color:#64748b;font-size:13px">Inverse · inverse.ge</p></div>`;
  const mailed = await sendMail(email, `მოწვევა — ${company.name}`, text, html);

  revalidatePath('/manage/team');
  return { notice: email, mailed };
}

export async function cancelInvite(id: string): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  await supabase.from('company_invites').delete().eq('id', id).is('accepted_at', null);
  revalidatePath('/manage/team');
}

export async function removeMember(id: string): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  await supabase.rpc('remove_team_member', { p_user: id });
  revalidatePath('/manage/team');
}

/** A deactivated employee back on (no new invite needed). */
export async function restoreMember(id: string): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  await supabase.rpc('restore_team_member', { p_user: id });
  revalidatePath('/manage/team');
}

/** Which modules a counter may count in. */
export async function setModules(id: string, formData: FormData): Promise<void> {
  const { profile } = await requireSession();
  if (profile.role !== 'owner' && profile.role !== 'admin') return;
  const all = ['stock', 'expiry', 'assets'];
  const modules = formData
    .getAll('modules')
    .map(String)
    .filter((m) => all.includes(m));
  if (!modules.length) return;
  const sites = formData
    .getAll('sites')
    .map(String)
    .filter((v) => /^[0-9a-f-]{36}$/.test(v));
  const supabase = await createClient();
  await supabase
    .from('user_profiles')
    .update({
      modules,
      sites,
      can_open: formData.get('can_open') === '1',
      can_see_book: formData.get('can_see_book') === '1',
    })
    .eq('id', id)
    .eq('role', 'member');
  revalidatePath('/manage/team');
}

/** A member's role (owner: manager / counter / viewer; manager: counter / viewer). */
export async function setRole(id: string, formData: FormData): Promise<void> {
  await requireSession();
  const role = String(formData.get('role') ?? '');
  if (!['admin', 'member', 'viewer'].includes(role)) return;
  const supabase = await createClient();
  await supabase.rpc('set_member_role', { p_user: id, p_role: role });
  revalidatePath('/manage/team');
}

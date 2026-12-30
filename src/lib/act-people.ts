import type { SupabaseClient } from '@supabase/supabase-js';

/** Who signs a stock act, in this order: names[i] belongs to ACT_ROLES[i] (0114). */
export const ACT_ROLES = [
  'საწყობზე პასუხისმგებელი',
  'ინვენტარიზაციის სპეციალისტი',
  'კომისიის წევრი',
  'კომისიის წევრი',
  'კომისიის წევრი',
] as const;

export type ActPeople = {
  org: string;
  address: string;
  names: string[];
  /** yyyy-mm-dd chosen in the calendar; null = the automatic date. */
  act_date: string | null;
};

/** The act's company and people; null until they are written. RLS: own company. */
export async function actPeople(supabase: SupabaseClient, id: string): Promise<ActPeople | null> {
  const { data } = await supabase
    .from('act_people')
    .select('org, address, names, act_date')
    .eq('stocktake_id', id)
    .maybeSingle<ActPeople>();
  return data ?? null;
}

/** For the form: the people of the company's last act, and its team to choose from. */
export async function peopleToChoose(
  supabase: SupabaseClient,
  companyId: string,
  client: string | null,
) {
  const [last, team] = await Promise.all([
    supabase
      .from('act_people')
      .select('org, address, names, act_date, stocktakes!inner (client_name)')
      .eq('company_id', companyId)
      // One company may count for several clients: only this client's last act.
      .eq('stocktakes.client_name', client ?? '')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle<ActPeople>(),
    supabase
      .from('user_profiles')
      .select('full_name')
      .eq('company_id', companyId)
      .not('full_name', 'is', null)
      .order('full_name')
      .returns<{ full_name: string }[]>(),
  ]);
  const team1 = (team.data ?? []).map((t) => t.full_name.trim()).filter(Boolean);
  return { last: last.data ?? null, team: [...new Set(team1)] };
}

import { allRows, propertySession } from '../load';
import EventsView, { type EventRow } from './events-view';

export default async function PropertyEventsPage() {
  const { supabase } = await propertySession();
  const rows = await allRows<EventRow>((a, b) =>
    supabase
      .from('property_events')
      .select(
        'id, asset_id, direction, kind, happened_on, amount, document_no, note, leaves, cancelled_at, asset:property_assets(inv_no, name)',
      )
      .order('happened_on', { ascending: false })
      .order('id')
      .range(a, b),
  );
  return <EventsView rows={rows} />;
}

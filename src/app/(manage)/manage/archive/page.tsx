import StocktakesView from '../stocktakes/stocktakes-view';
import ProductHistory from './history';

export const metadata = { title: 'არქივი' };

/** One product's counts over all stocktakes, and under it the archived stocktakes. */
export default async function ArchivePage({ searchParams }: PageProps<'/manage/archive'>) {
  const { sku, pid } = await searchParams;
  return (
    <div className="grid gap-5">
      <ProductHistory
        code={typeof sku === 'string' ? sku.trim() : ''}
        pid={typeof pid === 'string' ? pid : ''}
      />
      <StocktakesView searchParams={searchParams} archived />
    </div>
  );
}

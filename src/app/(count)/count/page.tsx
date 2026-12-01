import CounterHome from './counter-home';

/** Fixed-assets counter app (home screen: /count). */
export default async function CountHome({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const { m } = await searchParams;
  return <CounterHome app="assets" m={m} />;
}

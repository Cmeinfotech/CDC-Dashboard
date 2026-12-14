import AmazonInventoryRestock from '../../../components/AmazonInventoryRestock';

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ view?: string; month?: string; brand?: string; filter?: string }> }) {
  const { view, month, brand, filter } = await searchParams;
  return <AmazonInventoryRestock initialRestock={view === 'restock'} initialMonth={month} initialBrand={brand} initialNeeded={filter === 'needed'} />;
}

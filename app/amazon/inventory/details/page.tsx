import { notFound } from 'next/navigation';
import AmazonInventoryRestock, { type InventoryDetail } from '../../../../components/AmazonInventoryRestock';
import { GlobalDateRangeProvider } from '../../../../components/GlobalDateRange';

const sheets = ['sku-detail', 'inventory-health', 'restock-detail', 'top-moving', 'slow-moving', 'shipment-demand'] as const satisfies readonly InventoryDetail[];

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[2-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export default async function InventoryDetailsPage({ searchParams }: { searchParams: Promise<{ sheet?: string; month?: string; filter?: string; brand?: string; startDate?: string; endDate?: string }> }) {
  const { sheet, month, filter, brand, startDate, endDate } = await searchParams;
  const detail = sheets.find(value => value === sheet);
  if (!detail) notFound();
  const content = <AmazonInventoryRestock detail={detail} initialMonth={month} detailFilter={filter} initialBrand={detail === 'restock-detail' ? brand : undefined} />;
  if (month === undefined && startDate === undefined && endDate === undefined) return content;
  const initialRange = validDate(startDate) && validDate(endDate) && startDate <= endDate
    ? { startDate, endDate }
    : { startDate: '', endDate: '' };
  return <GlobalDateRangeProvider key={JSON.stringify([detail, month, filter, brand, initialRange])} initialRange={initialRange}>
    {content}
  </GlobalDateRangeProvider>;
}

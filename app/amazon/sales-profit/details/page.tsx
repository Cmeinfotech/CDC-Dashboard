import AmazonSalesProfit from '../../../../components/AmazonSalesProfit';
import { ShipmentOrderDetails } from '../../../../components/SalesProfitShipmentDemand';

export default async function SalesProfitDetailsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    if (typeof value === 'string') query.append(name, value);
    else for (const entry of value ?? []) query.append(name, entry);
  }
  const detailQuery = query.toString();
  const shipmentDate = query.get('shipmentDate');
  if (shipmentDate !== null) {
    return <ShipmentOrderDetails key={detailQuery} date={shipmentDate} asOf={query.get('asOf') ?? undefined} group={query.get('shipmentGroup')} />;
  }
  return <AmazonSalesProfit key={detailQuery} details detailQuery={detailQuery} />;
}

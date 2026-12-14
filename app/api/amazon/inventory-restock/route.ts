import { join } from 'node:path';
import { accessGuard } from '../../../../services/accessSecurity.mjs';
import { readAmazonJson } from '../../../../services/amazonDataSecurity.mjs';
import { monitorRoot, readJson } from '../../../../services/amazonMonitorStore.mjs';
import { availableInventoryCost, historicalRestockSales, inventoryRows, rollingInventoryDemand } from '../../../../services/inventoryRestock.mjs';
import { salesProfitShipmentStatus } from '../../../../services/salesProfitShipmentStatus.mjs';

export async function GET(request: Request) {
  const denied = accessGuard(request, { amazon: true });
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const month = params.get('month');
  const overview = params.get('overview') === '1';
  const previousYear = params.get('previousYear') === '1';
  const asOf = params.get('asOf');
  const startDate = params.get('startDate');
  const demandDate = asOf ? new Date(`${asOf}T00:00:00Z`) : new Date();
  if (asOf !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isFinite(demandDate.getTime()) || demandDate.toISOString().slice(0, 10) !== asOf)) {
    return Response.json({ error: 'Select a valid end date.' }, { status: 400 });
  }
  if (startDate !== null) {
    const start = new Date(`${startDate}T00:00:00Z`);
    if (!asOf || startDate > asOf || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== startDate) {
      return Response.json({ error: 'Select a valid start date on or before the end date.' }, { status: 400 });
    }
  }
  if (month !== null && !/^[2-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
    return Response.json({ error: 'Select a valid restock month.' }, { status: 400 });
  }

  try {
    const root = monitorRoot();
    const source = join(process.cwd(), 'outputs', 'amazon-cdc');
    const [catalog, inventory, orders, planning, unitCosts] = await Promise.all([
      readJson(join(root, 'latest.json')).then(latest => latest ? readJson(join(root, 'runs', latest.id + '.json')) : null),
      readAmazonJson(join(source, 'inventory.json')),
      month || asOf || overview || previousYear ? readAmazonJson(join(source, 'order-report.json')) : null,
      overview ? readAmazonJson(join(source, 'inventory-planning.json')).catch(() => null) : null,
      overview && !previousYear ? readJson(join(root, 'inventory-unit-costs.json')).catch(() => null) : null,
    ]);
    const stock = inventoryRows(catalog, inventory, planning);
    const marketplace = catalog?.marketplaceId || inventory?.marketplaceId;
    const validOrders = !marketplace || orders?.marketplaceId === marketplace ? orders : null;
    if (previousYear) {
      const year = new Date().getUTCFullYear() - 1;
      const periodEnd = new Date(Date.UTC(year, 11, 31));
      const demand = rollingInventoryDemand(stock, validOrders, periodEnd, `${year}-01-01`, true);
      const shipmentStatus = salesProfitShipmentStatus(validOrders, asOf);
      return Response.json({ year, demand, shipmentStatus }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const planningMonth = month ?? asOf?.slice(0, 7);
    const history = planningMonth ? historicalRestockSales(stock, validOrders, planningMonth) : null;
    const rolling = overview ? rollingInventoryDemand(stock, validOrders, demandDate, startDate) : null;
    const { bySku, ...demand } = rolling && 'bySku' in rolling ? rolling : {};
    const rows = history?.rows ?? stock;
    return Response.json({
      ...history,
      demand: bySku ? demand : null,
      rows: bySku ? rows.map((row: (typeof stock)[number]) => ({ ...row, ...bySku.get(row.sku) })) : rows,
      inventoryUpdatedAt: (!marketplace || marketplace === inventory?.marketplaceId) ? inventory?.pulledAt : null,
      inventoryCostUsd: availableInventoryCost(stock, unitCosts, marketplace),
      catalogUpdatedAt: catalog?.capturedAt,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Saved Amazon inventory or order history could not be read. Try again.' }, { status: 503 });
  }
}

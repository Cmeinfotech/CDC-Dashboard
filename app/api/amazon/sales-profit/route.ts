import { isolatedSalesProfitExport } from '../../../../services/isolatedSalesProfitExport.mjs';
import { salesProfitTestingRange } from '../../../../services/salesProfitTestingRange.mjs';
import { withSalesProfitRequest } from '../../../../services/salesProfitRequest.mjs';
import { readAmazonJson } from '../../../../services/amazonDataSecurity.mjs';
import { readJson, monitorRoot } from '../../../../services/amazonMonitorStore.mjs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { accessGuard } from '../../../../services/accessSecurity.mjs';
import { salesProfitView } from '../../../../services/salesProfit.mjs';

import { resolveSalesProfitStock } from '../../../../services/salesProfitStock.mjs';
import { salesProfitMonthlyHistory, sixMonthSalesProfitRange } from '../../../../services/salesProfitMonthlyHistory.mjs';
import { salesProfitStockForRange, salesProfitFinanceForRange } from '../../../../services/salesProfitHistory.mjs';
import { liveSalesProfit } from '../../../../services/liveSalesProfit.mjs';
import { COGS_RATE_PARAM, DEFAULT_HANDLING_RATE, HANDLING_RATE_PARAM, parseCogsPercent, parseHandlingRate } from '../../../../services/salesProfitHandling.mjs';
import { isAmazonConfigured } from '../../../../services/amazonSpApi';

function validDates(params: URLSearchParams) {
  const start = params.get('startDate') || '', end = params.get('endDate') || '';
  return ![start, end].some(value => value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) && !(start && end && start > end);
}
async function running(includeSources = false) {
  const names = includeSources ? ['sales-profit', 'sales-profit-finances', 'inventory-pull', 'orders-history', 'sales-profit-inventory-history'] : ['sales-profit'];
  const states = await Promise.all(names.map(async name => {
    const lock = await readJson(join(monitorRoot(), name + '.lock'));
    if (!lock?.pid) return false;
    try { process.kill(lock.pid, 0); return true; } catch { return false; }
  }));
  return states.some(Boolean);
}
export async function GET(request: Request) { return withSalesProfitRequest(() => getSalesProfit(request)); }
async function getSalesProfit(request: Request) {
  const denied = accessGuard(request, { amazon: true }); if (denied) return denied;
  const params = new URL(request.url).searchParams;
  if (!validDates(params)) return Response.json({ error: 'Invalid date range.' }, { status: 400 });
  const handlingRate = params.has(HANDLING_RATE_PARAM) ? parseHandlingRate(params.get(HANDLING_RATE_PARAM)) : DEFAULT_HANDLING_RATE;
  if (handlingRate === null) return Response.json({ error: 'Enter a non-negative handling charge with up to two decimal places.' }, { status: 400 });
  if (params.has(COGS_RATE_PARAM) && parseCogsPercent(params.get(COGS_RATE_PARAM)) === null) return Response.json({ error: 'Enter a product cost percentage from 0 to 100 with up to two decimal places.' }, { status: 400 });
  try {
    if (params.get('format') === 'xlsx') {
      const bytes=await isolatedSalesProfitExport(params);
      return new Response(bytes,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="Amazon-Sales-Profit.xlsx"','Cache-Control':'no-store'}});
    }
    if (params.get('view') === 'history') {
      const [report,finance,ledger,pulling]=await Promise.all([readAmazonJson(join(process.cwd(),'outputs','amazon-cdc','order-report.json')),salesProfitFinanceForRange(new URLSearchParams({startDate:sixMonthSalesProfitRange().start})),readJson(join(monitorRoot(),'sales-profit-inventory-history.json')),running(true)]);
      return Response.json({...salesProfitMonthlyHistory(report,finance,ledger,undefined,handlingRate),running:pulling},{headers:{'Cache-Control':'no-store'}});
    }
    const sheet = params.get('sheet');
    const ordersOnly = sheet === 'Total Orders';
    const parents = new Set(params.getAll('parentAsin').map(value => value.trim().toUpperCase()).filter(Boolean));
    let catalogRequest: Promise<any> | undefined;
    const loadCatalog = () => catalogRequest ??= readJson(join(monitorRoot(), 'latest.json')).then(latest => latest ? readJson(join(monitorRoot(), 'runs', latest.id + '.json')) : null);
    const needsFinance = !sheet || sheet === 'Total Orders' || ['Actual Order Records', 'Refunded Order Records', 'Financial Transactions', 'Refund Transactions', 'Financial Breakdown', 'Legacy Financial Events'].includes(sheet);
    const loadStock = async () => {
      const [inventory, fbaInventory, selectStock, inventoryHistory] = await Promise.all([
        loadCatalog(),
        readAmazonJson(join(process.cwd(), 'outputs', 'amazon-cdc', 'inventory.json')),
        salesProfitStockForRange(params),
        readJson(join(monitorRoot(), 'sales-profit-inventory-history.json')),
      ]);
      return selectStock(resolveSalesProfitStock(inventory, fbaInventory), inventoryHistory);
    };
    const [report, progress, pulling, orderProgress, finance, financeProgress, stock, catalog] = await Promise.all([
      readAmazonJson(join(process.cwd(), 'outputs', 'amazon-cdc', 'order-report.json')),
      readJson(join(monitorRoot(), 'sales-profit-progress.json')),
      running(!ordersOnly),
      readAmazonJson(join(process.cwd(), 'outputs', 'amazon-cdc', 'order-history-status.json')),
      needsFinance ? salesProfitFinanceForRange(params) : null,
      needsFinance ? readJson(join(monitorRoot(), 'sales-profit-finances-progress.json')) : null,
      !sheet || ['Listing_Snapshots', 'Inventory Ledger History'].includes(sheet) ? loadStock() : null,
      parents.size ? loadCatalog() : null,
    ]);
    if (!params.get('sheet') && params.get('format') !== 'xlsx') params.set('_summary', '1');
    const orderProductAsins = parents.size ? new Set(parents) : null;
    if (orderProductAsins) for (const product of catalog?.products ?? []) {
      if (product.parentAsins?.some((parent: string) => parents.has(parent.toUpperCase())) && product.asin) {
        orderProductAsins.add(product.asin.toUpperCase());
      }
      if (parents.has(String(product.asin || '').toUpperCase())) {
        for (const child of product.childAsins ?? []) orderProductAsins.add(String(child).toUpperCase());
      }
    }
    const data = liveSalesProfit(report, finance, stock, params, undefined, { ordersOnly, orderProductAsins });

    const result = salesProfitView(data, params);
    const effectiveProgress = progress ? { ...progress, jobs: progress.jobs?.map((job: { name: string; status: string; error?: string }) => job.name === 'Orders' && orderProgress?.status === 'complete' ? { ...job, status: 'complete', error: undefined } : job) } : null;
    return Response.json(result ? { ...result, notes: data.notes, importedAt: data.importedAt, coverage: data.coverage, listingSnapshotAt: data.listingSnapshotAt, previousListingSnapshotAt: data.previousListingSnapshotAt, running: pulling, progress: effectiveProgress, financeUpdatedAt: finance?.pulledAt, financeError: financeProgress?.status === 'failed' ? financeProgress.error : undefined } : { error: 'Sheet not found.' }, { status: result ? 200 : 404, headers: { 'Cache-Control': 'no-store' } });
  } catch { return Response.json({ error: 'Saved Amazon sales data could not be read securely. Retry or pull latest data.' }, { status: 503 }); }
}
export async function POST(request: Request) {
  const denied = accessGuard(request, { amazon: true }); if (denied) return denied;
  const params = new URL(request.url).searchParams;
  if (!validDates(params)) return Response.json({ error: 'Invalid date range.' }, { status: 400 });
  if (!isAmazonConfigured()) return Response.json({ error: 'Amazon credentials are not configured.' }, { status: 503 });
  const testingRange = salesProfitTestingRange();
  const requestedEnd = params.get('endDate') || testingRange.endDate;
  if (requestedEnd > testingRange.endDate) return Response.json({ error: 'Amazon pulls cannot include future dates.' }, { status: 400 });
  const end = requestedEnd < testingRange.startDate ? testingRange.endDate : requestedEnd;
  try {
    if (!await running()) await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [join(process.cwd(), 'scripts', 'pull-amazon-sales-profit.mjs'), '--start', testingRange.startDate, '--end', end], { cwd: process.cwd(), env: process.env, detached: true, windowsHide: true, stdio: 'ignore' });
      child.once('error', reject); child.once('spawn', () => { child.unref(); resolve(); });
    });
    return Response.json({ running: true }, { status: 202 });
  } catch { return Response.json({ error: 'Could not start the Amazon Sales & Profit pull.' }, { status: 500 }); }
}




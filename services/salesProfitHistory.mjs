import { resolveSalesProfitStock } from './salesProfitStock.mjs';
import { join } from 'node:path';
import { stat } from 'node:fs/promises';
import { monitorRoot, readJson, atomicJson } from './amazonMonitorStore.mjs';
export function previousSalesProfitPeriod(params, now = new Date()) {
  const end = params.get('endDate') || now.toISOString().slice(0,10);
  const start = params.get('startDate') || new Date(Date.parse(end)-29*86400000).toISOString().slice(0,10);
  const duration = Date.parse(end)-Date.parse(start)+86400000;
  return { start: new Date(Date.parse(start)-duration).toISOString().slice(0,10), end: new Date(Date.parse(start)-86400000).toISOString().slice(0,10) };
}
export function selectStockSnapshotDate(dates, start, end) { return dates.filter(date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>=start&&date<=end).sort().at(-1)||null; }
export async function previousSalesProfitStock(params) {
  const period=previousSalesProfitPeriod(params), index=await readJson(join(monitorRoot(),'stock-history-index.json'),{dates:[]});
  const date=selectStockSnapshotDate(index.dates,period.start,period.end);
  return date?readJson(join(monitorRoot(),'stock-history',date+'.json')):null;
}

export async function salesProfitStockForRange(params, now = new Date()) {
  const end = params.get('endDate') || now.toISOString().slice(0, 10);
  const start = params.get('startDate') || new Date(Date.parse(end) - 29 * 86400000).toISOString().slice(0, 10);
  const previous = previousSalesProfitPeriod(params, now);
  const { dates } = await readJson(join(monitorRoot(), 'stock-history-index.json'), { dates: [] });
  const currentDate = selectStockSnapshotDate(dates, start, end);
  const previousDate = selectStockSnapshotDate(dates, previous.start, previous.end);
  const snapshot = date => date ? readJson(join(monitorRoot(), 'stock-history', date + '.json')) : null;
  const [currentSnapshot, previousSnapshot] = await Promise.all([snapshot(currentDate), snapshot(previousDate)]);
  return (latest, history) => {
    const latestDate = String(latest?.capturedAt || '').slice(0, 10);
    const current = latestDate >= start && latestDate <= end && latestDate >= (currentDate || '') ? latest : currentSnapshot;
    return { ...current, previousSnapshot, history };
  };
}

// Retain only coverage metadata so pagination does not decrypt every archive.
let financeIndex;
async function financeFileVersion(file) {
  try {
    const { ino, size, mtimeMs, ctimeMs } = await stat(file);
    return [ino, size, mtimeMs, ctimeMs];
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

export async function salesProfitFinanceForRange(params) {
  const now = new Date();
  const end = params.get('endDate') || now.toISOString().slice(0, 10);
  const previous = previousSalesProfitPeriod(params, now);
  const root = monitorRoot();
  const files = ['sales-profit-finances', 'sales-profit-finances-history', 'sales-profit-test-finances'].map(name => join(root, name + '.json'));
  const version = JSON.stringify([root, await Promise.all(files.map(financeFileVersion))]);
  const overlap = (source, start, finish) => Math.max(0, Math.min(Date.parse(source.end), Date.parse(finish)) - Math.max(Date.parse(source.start), Date.parse(start)) + 86400000) || 0;
  const score = source => overlap(source, previous.start, end);
  const compare = (a, b) => score(b) - score(a) || String(b.pulledAt || '').localeCompare(String(a.pulledAt || ''));
  if (financeIndex?.version === version) {
    const selected = [...financeIndex.sources].sort(compare)[0];
    if (!selected) return null;
    const source = await readJson(selected.file);
    if (source) return source;
    // A snapshot can expire without its file changing. Re-evaluate the alternatives.
  }
  const sources = (await Promise.all(files.map(async file => ({ file, source: await readJson(file) })))).filter(entry => entry.source);
  financeIndex = { version, sources: sources.map(({ file, source: { start, end, pulledAt } }) => ({ file, start, end, pulledAt })) };
  return sources.sort((a, b) => compare(a.source, b.source))[0]?.source || null;
}

export async function captureSalesProfitStock(catalog, inventory) {
  if(!catalog||!inventory||String(catalog.capturedAt).slice(0,10)!==String(inventory.pulledAt).slice(0,10)||catalog.marketplaceId!==inventory.marketplaceId)return false;
  const resolved=resolveSalesProfitStock(catalog,inventory),date=String(inventory.pulledAt).slice(0,10);
  const snapshot={marketplaceId:catalog.marketplaceId,capturedAt:catalog.capturedAt,inventoryPulledAt:inventory.pulledAt,source:'Saved daily catalog and FBA inventory',products:resolved.products.map(({sku,asin,title,listing,stockSource,stockCapturedAt})=>({sku,asin,title,listing,stockSource,stockCapturedAt}))};
  await atomicJson(join(monitorRoot(),'stock-history',date+'.json'),snapshot);
  const index=await readJson(join(monitorRoot(),'stock-history-index.json'),{dates:[]});
  await atomicJson(join(monitorRoot(),'stock-history-index.json'),{dates:[...new Set([...index.dates,date])].sort()});
  return true;
}

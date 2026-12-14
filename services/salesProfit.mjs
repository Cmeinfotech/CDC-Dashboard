import { matchesSalesProfitFilter } from './salesProfitViewFilter.mjs';

const salesMetricColumns = {
  'total-sales': ['Ordered Sales (USD)', 'Item Sales (USD)'],
  'net-sales': ['Revenue After Promotions (USD)'],
  shipping: ['Shipping (USD)'],
  promotions: ['Promotions (USD)'],
  taxes: ['Taxes Collected (USD)', 'Item Tax (USD)', 'Shipping Tax (USD)', 'Gift Wrap Tax (USD)'],
};
const salesMetricSheets = new Set(['Daily Sales', 'Weekly Sales', 'Monthly Sales', 'Daily Product Sales', 'Monthly Product Sales']);
const profitTrendSheets = new Set(['Daily Profit Trend', 'Weekly Profit Trend', 'Monthly Profit Trend']);

export function salesProfitView(data, params) {
  const sheets = Object.keys(data.tables).map(name => ({ name }));
  const name = params.get('sheet');
  if (!name) return { source: data.source, period: data.period, previousPeriod: data.previousPeriod, importedAt: data.importedAt, metrics: data.metrics, sheets };
  if (!Object.hasOwn(data.tables, name)) return null;
  const table = data.tables[name];
  const search = (params.get('search') || '').trim().toLowerCase();
  const filter = params.get('filter') || '';
  const rows = table.rows.filter(row => (!search || row.some(cell => String(cell ?? '').toLowerCase().includes(search))) && matchesSalesProfitFilter(row, name, filter));
  let columns = table.columns;
  let filterCounts;
  if (name === 'Total Orders') {
    filterCounts = Object.fromEntries(['', 'actual', 'cancelled', 'refund-return', 'fba', 'fbm'].map(key => [key || 'all', table.rows.filter(row => matchesSalesProfitFilter(row, name, key)).length]));
  } else if (name === 'Listing_Snapshots') {
    filterCounts = Object.fromEntries(['', 'active-listings', 'inactive-listings', 'stock-in', 'stock-out'].map(key => [key || 'all', table.rows.filter(row => matchesSalesProfitFilter(row, name, key)).length]));
  } else if (salesMetricSheets.has(name)) {
    const available = Object.fromEntries(Object.entries(salesMetricColumns).map(([key, headings]) => [key, headings.map(heading => table.columns.indexOf(heading)).filter(index => index >= 0)]));
    filterCounts = Object.fromEntries([['all', table.rows.length], ...Object.entries(available).map(([key, indexes]) => [key, indexes.length ? table.rows.filter(row => indexes.some(index => row[index] != null && row[index] !== '')).length : 0])]);
    const selectedIndexes = available[filter];
    if (selectedIndexes?.length) {
      const idIndexes = table.columns.map((heading, index) => /^(Period|Date|Month|ASIN|SKU|Product Name)$/.test(heading) ? index : -1).filter(index => index >= 0);
      const keepIndexes = [...new Set([...idIndexes, ...selectedIndexes])];
      columns = keepIndexes.map(index => table.columns[index]);
      for (let i = 0; i < rows.length; i++) rows[i] = keepIndexes.map(index => rows[i][index]);
    }
  }
  const pages = Math.max(1, Math.ceil(rows.length / 50));
  const page = Math.min(pages, Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1));
  return { name, columns, rows: rows.slice((page - 1) * 50, page * 50), total: rows.length, page, pages, period: data.period, ...(filterCounts ? { filterCounts } : {}), ...(profitTrendSheets.has(name) ? { chartRows: table.rows } : {}) };
}

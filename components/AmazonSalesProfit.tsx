'use client';
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { formatSalesProfitValue as format, metricChangePresentation } from '../services/salesProfitPresentation.mjs';
import Link from 'next/link';
import { ChevronDown, RefreshCw, Download, TrendingUp, TrendingDown, LayoutGrid } from 'lucide-react';
import { useGlobalDateRange } from './GlobalDateRange';
import SalesProfitFulfillmentChart from './SalesProfitFulfillmentChart';
import SalesProfitTrendChart from './SalesProfitTrendChart';
import { DEFAULT_HANDLING_RATE, HANDLING_RATE_PARAM, formatHandlingRate, parseHandlingRate } from '../services/salesProfitHandling.mjs';

import type { SettingsRange } from './SettingsDateRange';
import SalesProfitShipmentDemand from './SalesProfitShipmentDemand';

const MARKETPLACES = ['Amazon', 'Walmart', 'eBay', 'Shopify'] as const;
type Marketplace = typeof MARKETPLACES[number];
type MarketplaceView = 'All Platforms' | Marketplace;
const MARKETPLACE_VIEWS = ['All Platforms', ...MARKETPLACES] as const;
const MARKETPLACE_STORAGE_KEY = 'cdc:sales-profit:marketplace';
const SAMPLE_METRICS: Record<string, [number, number][]> = {
  'Total Orders': [[1120, 1050], [640, 590], [480, 450]],
  'Actual Orders': [[1010, 950], [580, 530], [440, 410]],
  'Cancelled Orders': [[35, 40], [20, 22], [12, 14]],
  'Refund / Return Orders': [[75, 60], [40, 38], [28, 26]],
  'Ordered Sales (Gross)': [[45680, 42150], [24150, 21960], [20520, 18840]],
  'Revenue After Promotions (USD)': [[44980, 41490], [23740, 21580], [20150, 18530]],
  'Shipping Charged': [[520, 485], [340, 305], [280, 250]],
  'Promotions': [[1220, 1145], [750, 685], [650, 560]],
  'Taxes Collected': [[3160, 2930], [1690, 1540], [1420, 1315]],
  'Active Listings': [[960, 935], [540, 560], [420, 405]],
  'Units Sold': [[1095, 1025], [625, 575], [465, 430]],
  'Provisional Profit': [[43000, 39640], [22650, 20580], [19400, 17800]],
  'Included Estimated Cost': [[2190, 2050], [1250, 1150], [930, 860]],
  'Amazon Fees (Posted USD)': [[-4950, -4630], [-2710, -2440], [-1510, -1410]],
  'Refunds (Posted USD)': [[-2240, -1990], [-1380, -1250], [-950, -880]],
};
const SAMPLE_COUNTS = [[128, 120], [64, 59], [47, 45]];
const SAMPLE_RATIOS = [[1.08, 1.05], [1.09, 1.07], [1.04, 1.03]];
const SAMPLE_PERCENTAGES = [[0.92, 0.90], [0.94, 0.91], [0.89, 0.87]];

const HANDLING_RATE_STORAGE = 'cdc-sales-profit-handling-rate';
const HANDLING_RATES_BY_RANGE_STORAGE = 'cdc-sales-profit-handling-rates-by-range';

function readHandlingRate(key: string) {
  try {
    const rates = JSON.parse(localStorage.getItem(HANDLING_RATES_BY_RANGE_STORAGE) || '{}');
    return parseHandlingRate(rates?.[key]) ?? parseHandlingRate(localStorage.getItem(HANDLING_RATE_STORAGE)) ?? DEFAULT_HANDLING_RATE;
  } catch { return DEFAULT_HANDLING_RATE; }
}

function setPreviousHandlingRate(params: URLSearchParams, startDate: string, endDate: string) {
  if (startDate && endDate) {
    const day = 86400000;
    const start = Date.parse(startDate);
    const end = Date.parse(endDate);
    if (Number.isFinite(start) && Number.isFinite(end)) {
      const previousStart = new Date(start - (end - start + day)).toISOString().slice(0, 10);
      const previousEnd = new Date(start - day).toISOString().slice(0, 10);
      try {
        const rates = JSON.parse(localStorage.getItem(HANDLING_RATES_BY_RANGE_STORAGE) || '{}');
        params.set('previousHandlingPerUnit', String(parseHandlingRate(rates[previousStart + ':' + previousEnd]) ?? DEFAULT_HANDLING_RATE));
      } catch { /* The API falls back to the supplied rate. */ }
    }
  }
}

type Metric = { label: string; current: string | number; previous: string | number };
type Meta = { listingSnapshotAt?: string; previousListingSnapshotAt?: string; financeError?: string; notes?: string[]; coverage?: { currentCovered: boolean; currentPartial: boolean; previousCovered: boolean }; importedAt?: string; financeUpdatedAt?: string; running?: boolean; progress?: { status: string; jobs?: { name: string; status: string; error?: string }[] } };
type Summary = Meta & { period: string; previousPeriod: string; metrics: Metric[]; sheets: { name: string; total: number }[] };
type Detail = Meta & { name: string; columns: string[]; rows: (string | number | null)[][]; total: number; page: number; pages: number; period: string; filterCounts?: Record<string, number>; chartRows?: (string | number | null)[][] };

function detailColumn(heading: string) {
  if (/product name|title|notes|formula|source fields|returned source/i.test(heading)) return 'detail-text';
  if (/quantity|units|price|tax|discount|amount|cost|profit|margin|sales|revenue|order lines|orders placed|order count/i.test(heading) && !/order id|status|channel|name/i.test(heading)) return 'detail-number';
  if (/status/i.test(heading)) return 'detail-status';
  return 'detail-identifier';
}
function detailValue(value: string | number | null, heading: string, row: (string | number | null)[], columns: string[]) {
  if (value === '' && /^(Shipping Price|Item Tax|Shipping Tax|Item Promotion Discount|Ship Promotion Discount|Gift Wrap Price|Gift Wrap Tax)$/.test(heading)) value = 0;
  if (value == null || value === '') return detailColumn(heading) === 'detail-number' ? 'Not reported' : '—';
  if (/date|^period$|^month$/i.test(heading) && typeof value === 'string' && /^\d{4}-\d{2}/.test(value)) {
    const parsed = new Date(value); if (Number.isFinite(parsed.getTime())) return parsed.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  if (detailColumn(heading) === 'detail-number' && Number.isFinite(Number(value))) {
    const number = Number(value);
    if (/margin|%/i.test(heading)) return (number * 100).toFixed(2) + '%';
    if (/price|tax|discount|amount|cost|profit|sales|revenue/i.test(heading)) {
      const currency = String(row[columns.indexOf('Currency')] || 'USD');
      return number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (/^[A-Z]{3}$/.test(currency) ? ' ' + currency : '');
    }
    return number.toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  return String(value);
}

function metricTarget(label: string, startDate: string, endDate: string, handlingRate: number) {
  if (label === 'Active Listings') return '/?page=productCatalog';
  const sheet = label === 'Total Profit' ? 'Daily Profit Trend' : /^(Orders Before Refunds|Units per Order \(Before Refunds\))$/.test(label) ? 'Total Orders' : label === 'Actual Orders' || label === 'Units per Order' ? 'Actual Order Records' : label === 'Refund / Return Orders' ? 'Refunded Order Records' : /Refund/.test(label) ? 'Refund Transactions' : /Fees/.test(label) ? 'Financial Breakdown' : /Listings/.test(label) ? 'Listing_Snapshots' : /Profit|Cost|Expenses|Fees|COGS|Handling/i.test(label) ? 'Product_Performance' : /Orders|orders|Units/.test(label) ? 'Total Orders' : 'Daily Sales';
  const params = new URLSearchParams({ sheet, metric: label, [HANDLING_RATE_PARAM]: String(handlingRate), ...(startDate ? { startDate } : {}), ...(endDate ? { endDate } : {}), ...(/Active & In-Stock/.test(label) ? { filter: 'stock-in' } : /Active & Out-of-Stock/.test(label) ? { filter: 'stock-out' } : label === 'Active Listings' ? { filter: 'active-listings' } : label === 'Inactive Listings' ? { filter: 'inactive-listings' } : label === 'FBA orders' ? { filter: 'fba' } : label === 'FBM orders' ? { filter: 'fbm' } : /Cancelled Orders/.test(label) ? { filter: 'cancelled' } : /Units per Order \(Before Refunds\)|Orders Before Refunds/.test(label) ? { filter: 'before-refunds' } : /Actual Orders|Units per Order$/.test(label) ? { filter: 'actual' } : {}) });
  const salesFilter = ({ 'Revenue After Promotions (USD)': 'net-sales', 'Shipping Charged': 'shipping', Promotions: 'promotions', 'Taxes Collected': 'taxes' } as Record<string, string>)[label];
  if (salesFilter) params.set('filter', salesFilter);
  return `/amazon/sales-profit/details?${params.toString()}`;
}
export default function AmazonSalesProfit({ details = false, detailQuery = '' }: { details?: boolean; detailQuery?: string }) {
  const [marketplace, setMarketplace] = useState<MarketplaceView>('Amazon');
  useEffect(() => {
    try {
      const saved = localStorage.getItem(MARKETPLACE_STORAGE_KEY);
      const selection = MARKETPLACE_VIEWS.find(view => view === saved);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore the browser preference after hydration.
      if (selection) setMarketplace(selection);
    } catch {
      // The default remains available when browser storage is blocked.
    }
  }, []);
  const selectMarketplace = (selection: MarketplaceView) => {
    setMarketplace(selection);
    try {
      localStorage.setItem(MARKETPLACE_STORAGE_KEY, selection);
    } catch {
      // Keep the current selection in memory when browser storage is blocked.
    }
  };
  const { startDate: appliedStart, endDate: appliedEnd, rangeRevision, availableRange, applyDateRange } = useGlobalDateRange();
  const [initialRangeRevision] = useState(rangeRevision);
  const initializedSalesDefault = useRef(false);
  useEffect(() => {
    if (details || appliedStart || appliedEnd || initializedSalesDefault.current) return;
    const timer = window.setTimeout(() => {
      initializedSalesDefault.current = true;
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const monthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
      const isoDate = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
      applyDateRange(isoDate(monthStart), isoDate(monthEnd));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [details, appliedStart, appliedEnd, applyDateRange]);
  const detailParams = new URLSearchParams(detailQuery);
  const useLinkedRange = details && rangeRevision === initialRangeRevision;
  const startDate = (useLinkedRange && detailParams.get('startDate')) || appliedStart || availableRange.startDate;
  const endDate = (useLinkedRange && detailParams.get('endDate')) || appliedEnd || availableRange.endDate;
  const detailSheet = details ? detailParams.get('sheet') || 'Daily Sales' : '';
  const handlingRateRangeKey = `${startDate || 'all'}:${endDate || 'all'}`;
  const [savedRate, setSavedRate] = useState<{ key: string; rate: number } | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Read browser-only settings after hydration.
    setSavedRate(current => current?.key === handlingRateRangeKey ? current : { key: handlingRateRangeKey, rate: readHandlingRate(handlingRateRangeKey) });
  }, [handlingRateRangeKey]);
  const handlingRate = parseHandlingRate(detailParams.get(HANDLING_RATE_PARAM)) ?? (savedRate?.key === handlingRateRangeKey ? savedRate.rate : null);
  const applyRate = (rate: number, range: SettingsRange) => {
    const key = range.startDate + ':' + range.endDate;
    setSavedRate({ key, rate });
    try {
      const ratesByRange = JSON.parse(localStorage.getItem(HANDLING_RATES_BY_RANGE_STORAGE) || '{}') as Record<string, unknown>;
      ratesByRange[key] = String(rate);
      localStorage.setItem(HANDLING_RATES_BY_RANGE_STORAGE, JSON.stringify(ratesByRange));
    } catch { /* Keep the rate for this view. */ }
    applyDateRange(range.startDate, range.endDate);
  };
  return <SalesProfitContent key={JSON.stringify([details, detailQuery, startDate, endDate])} details={details} detailQuery={detailQuery} detailSheet={detailSheet} startDate={startDate} endDate={endDate} handlingRate={handlingRate} applyRate={applyRate} marketplace={marketplace} setMarketplace={selectMarketplace} />;
}

function SalesProfitContent({ details, detailQuery, detailSheet, startDate, endDate, handlingRate, applyRate, marketplace, setMarketplace }: { marketplace: MarketplaceView; setMarketplace: (value: MarketplaceView) => void; details: boolean; detailQuery: string; detailSheet: string; startDate: string; endDate: string; handlingRate: number | null; applyRate: (rate: number, range: SettingsRange) => void }) {
  const { selectedProductParents, setSelectedProductParents } = useGlobalDateRange();
  const ordersView = detailSheet === 'Total Orders';
  const [orderSelectionReady, setOrderSelectionReady] = useState(!details);
  useEffect(() => {
    if (!details) return;
    const params = new URLSearchParams(detailQuery);
    if (params.has('parentAsin')) setSelectedProductParents(params.getAll('parentAsin').slice(-1));
    // The URL restores the filter for direct and new-tab navigation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrderSelectionReady(true);
  }, [details, detailQuery, setSelectedProductParents]);
  const productParents = details ? selectedProductParents.slice(-1) : selectedProductParents;
  const parentScope = productParents.join(',');
  const rate = handlingRate ?? DEFAULT_HANDLING_RATE;
  const rateLabel = formatHandlingRate(rate);
  const [scopeQuery, setScopeQuery] = useState(() => {
    const query = new URLSearchParams(detailQuery);
    return new URLSearchParams([...query].filter(([key]) => key === 'product' || key === 'singleProduct')).toString();
  });
  const scope = new URLSearchParams(scopeQuery);
  const filterHref = (href: string) => {
    if (!href.startsWith('/amazon/sales-profit/')) return href;
    const [path, query] = href.split('?');
    const params = new URLSearchParams(query);
    for (const [key, value] of scope) params.set(key, value);
    for (const parent of productParents) params.append('parentAsin', parent);
    return path + '?' + params;
  };
  const target = (label: string) => filterHref(metricTarget(label, startDate, endDate, rate));
  const coverageDialog = useRef<HTMLDialogElement>(null);
  const handlingDropdown = useRef<HTMLDetailsElement>(null);
  const [draftRate, setDraftRate] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [pulling, setPulling] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loadedDetail, setLoadedDetail] = useState<{ scope: string; table: Detail } | null>(null);
  const table = loadedDetail?.scope === parentScope ? loadedDetail.table : null;
  const [error, setError] = useState('');
  const [ordersExpanded, setOrdersExpanded] = useState(false);
  const [salesExpanded, setSalesExpanded] = useState(false);
  const [listingsExpanded, setListingsExpanded] = useState(false);
  const [unitsExpanded, setUnitsExpanded] = useState(false);
  const [pagination, setPagination] = useState({ scope: parentScope, page: 1 });
  const page = pagination.scope === parentScope ? pagination.page : 1;
  const setPage = (page: number) => setPagination({ scope: parentScope, page });
  const [requestLoading, setLoading] = useState(true);
  const loading = requestLoading || (details && loadedDetail?.scope !== parentScope && !error);
  const [rateUpdated, setRateUpdated] = useState(false);
  function closeHandlingDropdown() {
    if (handlingDropdown.current) {
      handlingDropdown.current.open = false;
      handlingDropdown.current.querySelector('summary')?.focus();
    }
  }
  function submitHandlingRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (handlingRate === null) return;
    const input = event.currentTarget.elements.namedItem('handlingRate') as HTMLInputElement;
    const nextRate = parseHandlingRate(draftRate);
    if (nextRate === null) {
      input.setCustomValidity('Enter a non-negative amount with up to two decimal places.');
      input.reportValidity();
      return;
    }
    closeHandlingDropdown();
    if (nextRate === rate) return;
    setLoading(true);
    setSummary(null);
    setError('');
    applyRate(nextRate, { startDate, endDate });
    setRateUpdated(true);
  }
  useEffect(() => {
    if (handlingRate === null || !orderSelectionReady) return;
    const controller = new AbortController();
    const params = new URLSearchParams(detailQuery);
    params.set(HANDLING_RATE_PARAM, String(handlingRate));
    for (const key of ['product', 'singleProduct']) params.delete(key);
    for (const [key, value] of new URLSearchParams(scopeQuery)) params.set(key, value);
    params.delete('parentAsin');
    if (parentScope) {
      for (const parent of parentScope.split(',')) params.append('parentAsin', parent);
    }
    setPreviousHandlingRate(params, startDate, endDate);
    params.delete('startDate'); params.delete('endDate');
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (details) { params.set('page', String(page)); }
    fetch(`/api/amazon/sales-profit?${params}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]), cache: 'no-store' }).then(async response => {
      const body = await response.json(); if (!response.ok) throw Error(body.error);
      if (controller.signal.aborted) return;
      if (details) setLoadedDetail({ scope: parentScope, table: body }); else setSummary(body); setError('');
    }).catch(caught => { if (!controller.signal.aborted) { setError(caught.message === 'Failed to fetch' ? 'Server connection lost. Restart the server and retry.' : caught.message); setSummary(current => current ? { ...current, running: false } : current); setLoadedDetail(current => current && { ...current, table: { ...current.table, running: false } }); } }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [details, detailQuery, page, startDate, endDate, refresh, handlingRate, scopeQuery, orderSelectionReady, parentScope]);
  const meta = details ? table : summary;
  const uncovered = Boolean(meta?.coverage && !meta.coverage.currentCovered);
  useEffect(() => {
    if (uncovered) coverageDialog.current?.showModal();
  }, [uncovered]);
  useEffect(() => {
    if (!meta?.running) return;
    const timer = window.setTimeout(() => setRefresh(value => value + 1), 5000);
    return () => window.clearTimeout(timer);
  }, [meta]);
  async function pullLatest() {
    setPulling(true);
    setError('');
    try {
      const response = await fetch('/api/amazon/sales-profit?' + new URLSearchParams({ startDate, endDate }), { method: 'POST' });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.running) throw Error(body?.error || `Could not start the Amazon pull (HTTP ${response.status}).`);
      if (details) setLoadedDetail(current => current && { ...current, table: { ...current.table, running: true } });
      else setSummary(current => current && { ...current, running: true });
      if (!meta) setRefresh(value => value + 1);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Amazon pull failed.'); }
    finally { setPulling(false); }
  }
  async function exportExcel() {
    setExporting(true);
    try {
      const params = new URLSearchParams({ ...Object.fromEntries(scope), startDate, endDate, format: 'xlsx', [HANDLING_RATE_PARAM]: String(rate) });
      setPreviousHandlingRate(params, startDate, endDate);
      const response = await fetch('/api/amazon/sales-profit?' + params, { cache: 'no-store' });
      if (!response.ok) { const body = await response.json(); throw Error(body.error || 'Excel export failed.'); }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url;
      link.download = 'Amazon-Sales-Profit-' + (startDate || 'latest') + '-' + (endDate || 'latest') + '.xlsx';
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Excel export failed.'); }
    finally { setExporting(false); }
  }
  const metrics = summary?.metrics || [];
  const salesSheets = ['Daily Sales', 'Weekly Sales', 'Monthly Sales', 'Daily Product Sales', 'Monthly Product Sales'];
  const profitTrendSheets = ['Daily Profit Trend', 'Weekly Profit Trend', 'Monthly Profit Trend'];
  const isProfitTrend = profitTrendSheets.includes(detailSheet);
  const salesSheetHref = (sheet: string) => `/amazon/sales-profit/details?${new URLSearchParams({ sheet, metric: 'Ordered Sales (Gross)', [HANDLING_RATE_PARAM]: String(rate), ...(startDate ? { startDate } : {}), ...(endDate ? { endDate } : {}) })}`;
  const profitTrendHref = (sheet: string) => `/amazon/sales-profit/details?${new URLSearchParams({ sheet, metric: 'Total Profit', [HANDLING_RATE_PARAM]: String(rate), ...(startDate ? { startDate } : {}), ...(endDate ? { endDate } : {}) })}`;
  const orderBreakdown = [
    { label: 'Actual Orders', filter: 'actual' },
    { label: 'Cancelled Orders', filter: 'cancelled' },
    { label: 'Refund / Return Orders', filter: 'refund-return' },
  ].flatMap(item => { const metric = metrics.find(entry => entry.label === item.label); return metric ? [{ ...item, metric }] : []; });
  const salesBreakdown = [
    { label: 'Revenue After Promotions (USD)', display: 'Net Sales' },
    { label: 'Shipping Charged', display: 'Shipping' },
    { label: 'Promotions', display: 'Promotions' },
    { label: 'Taxes Collected', display: 'Taxes' },
    { label: 'Amazon Fees (Posted USD)', display: 'Commissions and Fees' },
    { label: 'Handling Charges', display: 'Handling Charges' },
    { label: 'Refunds (Posted USD)', display: 'Refunds' },
  ].map(item => ({
    ...item,
    metric: metrics.find(entry => entry.label === item.label) ?? { label: item.label, current: 'Unavailable', previous: 'Unavailable' },
  }));
  const listingBreakdown = [
    { label: 'Active FBA Listings', display: 'Active FBA Listings' },
    { label: 'Active FBM Listings', display: 'Active FBM Listings' },
    { label: 'Active Listings with Unknown Fulfillment', display: 'Unknown fulfillment' },
    { label: 'Inactive Listings', display: 'Inactive Listings' },
    { label: 'Active & In-Stock Listings', display: 'Active & In-Stock Listings' },
    { label: 'Active & Out-of-Stock Listings', display: 'Active & Out-of-Stock Listings' },
    { label: 'In-Stock % of Active', display: 'In-Stock % of Active' },
  ].flatMap(item => { const metric = metrics.find(entry => entry.label === item.label); return metric ? [{ ...item, metric }] : []; });
  const unitsBreakdown = [
    { label: 'Units per Order', display: 'Units per Order' },
    { label: 'Units per Order (Before Refunds)', display: 'Units per Order (Before Refunds)' },
    { label: 'Revenue per Unit', display: 'Revenue per Unit' },
  ].flatMap(item => { const metric = metrics.find(entry => entry.label === item.label); return metric ? [{ ...item, metric }] : []; });
  const costBreakdown = [
    ...metrics.filter(metric => metric.label === 'Total Cost' && (metric.current !== 'Unavailable' || metric.previous !== 'Unavailable')).map(metric => ({ label: 'Actual Total Cost', metric, href: '' })),
    ...metrics.filter(metric => metric.label === 'Total Profit' && (typeof metric.current === 'number' || typeof metric.previous === 'number')).map(metric => ({ label: metric.label, metric, href: target(metric.label) })),
    ...metrics.filter(metric => metric.label === 'Profit Margin' && (typeof metric.current === 'number' || typeof metric.previous === 'number')).map(metric => ({ label: metric.label, metric, href: '' })),
  ];
  const estimatedCostMetric = metrics.find(metric => metric.label === 'Included Estimated Cost') ?? (() => {
    const handlingCharges = metrics.find(metric => metric.label === 'Handling Charges');
    return {
      label: 'Included Estimated Cost',
      current: handlingCharges?.current ?? 'Unavailable',
      previous: handlingCharges?.previous ?? 'Unavailable',
    };
  })();
  const nestedMetricLabels = [...orderBreakdown.map(item => item.label), ...salesBreakdown.map(item => item.label), ...listingBreakdown.map(item => item.label), ...unitsBreakdown.map(item => item.label), 'FBA orders', 'FBM orders', 'Handling Charges', 'Included Estimated Cost', 'Total Cost', 'Total Profit', 'Profit Margin'];
  const tableMetrics = Array.from(new Map(metrics.filter(metric => metric.label !== 'Orders Before Refunds' && !nestedMetricLabels.includes(metric.label)).map(metric => [metric.label, metric])).values());
  const detailFilterHref = (filter: string) => {
    const params = new URLSearchParams(detailQuery);
    for (const key of ['product', 'singleProduct', 'filter', 'page', 'parentAsin']) params.delete(key);
    for (const [key, value] of scope) params.set(key, value);
    for (const parent of productParents) params.append('parentAsin', parent);
    if (filter) params.set('filter', filter);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    return '/amazon/sales-profit/details?' + params;
  };
  const orderTypeHref = (filter: string) => {
    const params = new URLSearchParams(target('Total Orders').split('?')[1]);
    if (filter) params.set('filter', filter);
    return '/amazon/sales-profit/details?' + params;
  };
  const labels: Record<string, string> = { 'Units Sold': 'Total Units Sold', 'Ordered Sales (Gross)': 'Total Sales', 'Total Cost': 'Total Cost', 'Revenue After Promotions (USD)': 'Net Sales', 'Total Profit': 'Total Profit', 'Taxes Collected': 'Taxes Collected (Reported)', 'Amazon Fees (Posted USD)': 'Amazon Fees (Dated USD)', 'Refunds (Posted USD)': 'Refunds (Dated USD)', 'Included Estimated Cost': 'Total Cost (Estimated)', 'Period Profit Margin Before Product Cost': 'Profit Margin Before Product Costs', 'Provisional Profit': 'Total Profit (Provisional)', 'Handling Charges': `Handling Charges (Est. ${rateLabel}/unit)` };
  const metricValue = (metric: Metric, value: string | number, prior = false) => {
    if (value !== 'Unavailable') return format(metric, value);
    if ((scopeQuery || parentScope) && /Posted USD/.test(metric.label)) return 'Account-wide metric';
    if (['Total Cost', 'Total Profit', 'Profit Margin', 'Product Cost', 'Other Client Costs'].includes(metric.label)) return 'Needs product cost data';
    if (prior && /Listing|In-Stock|Out-of-Stock/.test(metric.label)) return 'No prior snapshot';
    if (['Actual Orders', 'Refund / Return Orders', 'Units per Order'].includes(metric.label)) return 'Refund data incomplete';
    return prior ? 'No prior data' : 'Source data unavailable';
  };
  const selectedMetric = (metric: Metric, platform: Marketplace): Metric | null => {
    if (platform === 'Amazon') return metric;
    if (metric.label.startsWith('Estimated Period Profit')) return null;
    const index = MARKETPLACES.indexOf(platform) - 1;
    if (['Period Profit Before Product Cost', 'Period Profit Margin Before Product Cost'].includes(metric.label)) {
      const values = ([0, 1] as const).map(period => {
        const netSales = SAMPLE_METRICS['Revenue After Promotions (USD)'][index][period];
        const profit = netSales - SAMPLE_METRICS['Included Estimated Cost'][index][period]
          + SAMPLE_METRICS['Amazon Fees (Posted USD)'][index][period] + SAMPLE_METRICS['Refunds (Posted USD)'][index][period];
        return metric.label.includes('Margin') ? profit / netSales : profit;
      });
      return { ...metric, current: values[0], previous: values[1] };
    }
    const samples = SAMPLE_METRICS[metric.label] ?? (
      /margin|%/i.test(metric.label) ? SAMPLE_PERCENTAGES
        : /Units per Order/i.test(metric.label) ? SAMPLE_RATIOS
        : SAMPLE_COUNTS
    );
    const [current, previous] = samples[index];
    return { ...metric, current, previous };
  };
  const comparisonCells = (source: Metric) => {
    if (marketplace === 'All Platforms') return MARKETPLACES.map(platform => {
      const metric = selectedMetric(source, platform);
      return <td key={platform} className="sales-marketplace-cell sales-marketplace-overview-cell">
        {metric ? <>
          <strong>{metricValue(metric, metric.current)}</strong>
          <span className="sales-marketplace-period">Prev. {metricValue(metric, metric.previous, true)}</span>
        </> : '—'}
      </td>;
    });
    const metric = selectedMetric(source, marketplace);
    if (!metric) return <><td>—</td><td>—</td><td>—</td><td>—</td></>;
    const numeric = (value: string | number) => typeof value === 'number' && Number.isFinite(value)
      ? value : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : null;
    const current = numeric(metric.current);
    const previous = numeric(metric.previous);
    const margin = /margin|%/i.test(metric.label);
    const difference = current === null || previous === null ? null : current - previous;
    const change = metricChangePresentation(metric, { current, previous, margin });
    const differenceText = difference === null ? '—' : margin
      ? `${difference > 0 ? '+' : ''}${(difference * 100).toFixed(2)} pp`
      : `${difference > 0 ? '+' : ''}${format(metric, difference)}`;
    return <>
      <td className="sales-marketplace-cell"><strong>{metricValue(metric, metric.current)}</strong></td>
      <td className="sales-marketplace-cell">{metricValue(metric, metric.previous, true)}</td>
      <td className="sales-marketplace-cell">{differenceText}</td>
      <td className="sales-marketplace-cell">
        <span className={`sales-marketplace-delta ${change.tone}`} title={change.description}>
          {change.direction === 'up' && <TrendingUp size={14} aria-hidden="true" />}
          {change.direction === 'down' && <TrendingDown size={14} aria-hidden="true" />}
          {change.label}
        </span>
      </td>
    </>;
  };
  const platformLogo = (platform: Marketplace) => (
    <img className="sales-marketplace-logo" src={`/marketplaces/${platform.toLowerCase()}.svg`} alt={platform} width={72} height={20} />
  );
  const metricLink = (href: string, label: string) => marketplace === 'Amazon'
    ? <Link href={href}>{label}</Link> : label;
  const groups = [
    { title: 'Orders', labels: ['Total Orders'] },
    { title: 'Sales Breakdown', labels: ['Ordered Sales (Gross)'] },
    { title: 'Listings & inventory', labels: ['Active Listings', 'Inactive Listings', 'Active & In-Stock Listings', 'Active & Out-of-Stock Listings', 'In-Stock % of Active'] },
    { title: 'Units & fulfillment', labels: ['Units Sold'] },
    { title: 'Profit', labels: ['Estimated Period Profit', 'Estimated Period Profit Margin', 'Period Profit Before Product Cost', 'Period Profit Margin Before Product Cost', 'Provisional Profit', 'Provisional Profit Margin'] },
  ];
  const metricGroups = groups.map(group => ({ title: group.title, metrics: group.labels.flatMap(label => tableMetrics.filter(metric => metric.label === label)) })).filter(group => group.metrics.length);
  const groupedLabels = new Set(metricGroups.flatMap(group => group.metrics.map(metric => metric.label)));
  const remainingMetrics = tableMetrics.filter(metric => !groupedLabels.has(metric.label));
  const expandedRowCounts: Record<string, number> = {
    'Total Orders': ordersExpanded ? orderBreakdown.length : 0,
    'Ordered Sales (Gross)': salesExpanded ? salesBreakdown.length + 1 + costBreakdown.length : 0,
    'Active Listings': listingsExpanded ? listingBreakdown.length : 0,
    'Units Sold': unitsExpanded ? unitsBreakdown.length : 0,
  };
  return <section className={`account-health-panel sales-profit-panel${details ? ' sales-profit-details' : ''}`}>
    {details && <Link className="account-health-back" href="/?page=salesProfit">← Back to Sales & Profit</Link>}
    <div className="account-health-head"><h2>{details ? (profitTrendSheets.includes(detailSheet) || salesSheets.includes(detailSheet) ? detailSheet : detailSheet === 'Listing_Snapshots' ? 'Listing Analytics' : detailSheet.replaceAll('_', ' ')) : 'Sales & Profit dashboard'}</h2><div className="account-health-actions">{!details && <details ref={handlingDropdown} className="sales-handling-dropdown" onToggle={event => {
      if (event.currentTarget.open) setDraftRate(String(rate));
    }}>
      <summary className="account-health-export dashboard-export-button">Handling charge {rateLabel}/unit <ChevronDown size={14} aria-hidden="true" /></summary>
      <form onSubmit={submitHandlingRate}>
        <label htmlFor="sales-handling-rate">Handling charge per unit (USD)</label>
        <input id="sales-handling-rate" name="handlingRate" inputMode="decimal" required value={draftRate} onChange={event => {
          event.currentTarget.setCustomValidity('');
          setDraftRate(event.target.value);
        }} />
        <div className="sales-handling-actions">
          <button type="button" className="secondary" onClick={closeHandlingDropdown}>Cancel</button>
          <button type="submit" className="primary" disabled={handlingRate === null}>Apply</button>
        </div>
      </form>
    </details>}<button className="account-health-export dashboard-export-button" disabled={pulling || meta?.running} onClick={() => void pullLatest()}><RefreshCw size={14} aria-hidden="true" />{pulling || meta?.running ? 'Pulling from Amazon…' : 'Pull latest from Amazon'}</button><button className="account-health-export dashboard-export-button" disabled={!meta || exporting || pulling || meta?.running} onClick={() => void exportExcel()}><Download size={14} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export Excel (.xlsx)'}</button></div></div>

    {details && !ordersView && !isProfitTrend && <form className="sales-product-filter" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const next = new URLSearchParams();
      const product = String(fields.get('product') || '').trim();
      if (product) next.set('product', product);
      if (fields.has('singleProduct')) next.set('singleProduct', '1');
      setPage(1);
      setLoading(true);
      setScopeQuery(next.toString());
      setRefresh(value => value + 1);
    }}>
      <label>Product ASIN <input type="search" name="product" defaultValue={scope.get('product') || ''} /></label>
        <label><input type="checkbox" name="singleProduct" defaultChecked={scope.has('singleProduct')} /> Single-product orders only</label>
        <button type="submit" className="secondary">Apply filter</button>
        <Link href={target('Total Orders')}>Total Orders</Link>
        <Link href="/?page=productCatalog">Listing Analytics</Link>
        <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent('Order ID,Purchase Date,Order Status,Fulfillment Channel,SKU,Item ID,Product Name,Quantity,Currency,Item Sales,Shipping,Discount,Tax,Refund Amount\r\n')} download="Walmart-Sales-Template.csv">Walmart sales template</a>
    </form>}
    <dialog ref={coverageDialog} className="sales-handling-dialog" aria-labelledby="sales-coverage-title">
      <h2 id="sales-coverage-title">Sales data coverage</h2>
      <p>{meta?.coverage?.currentPartial ? 'Saved orders cover only part of' : 'Saved orders are unavailable for'} {table?.period || summary?.period}.</p>
      <form method="dialog"><button className="primary">Close</button></form>
    </dialog>
    {rateUpdated && !loading && !error && <p role="status">Handling charge updated for {startDate} – {endDate}.</p>}
    {error && <p role="alert" className="account-health-error">{error}</p>}
    {meta?.coverage && !meta.coverage.currentCovered && <p role="status">{meta.coverage.currentPartial ? 'Partial totals for this date range use only saved Amazon orders. Order-based comparisons require full coverage.' : 'No saved Amazon orders are available for this date range.'}</p>}
    {!details && meta?.coverage?.currentCovered && !meta.coverage.previousCovered && <p role="status">Saved Amazon order history does not cover the full previous period. Some comparison values are unavailable.</p>}
    {loading && <p role="status">Loading Amazon sales data for the selected dates…</p>}
    {details ? <>
      {table && <>
        {salesSheets.includes(table.name) && <div className="sales-sheet-picker"><span>Sales sheet</span><div className="sales-order-type-filter" role="group" aria-label="Choose sales sheet">{salesSheets.map(sheet => <Link key={sheet} className={table.name === sheet ? 'active' : ''} aria-current={table.name === sheet ? 'page' : undefined} href={filterHref(salesSheetHref(sheet))}>{sheet}</Link>)}</div></div>}
        {profitTrendSheets.includes(table.name) && <div className="sales-sheet-picker"><span>Trend interval</span><div className="sales-order-type-filter" role="group" aria-label="Choose profit trend interval">{profitTrendSheets.map(sheet => <Link key={sheet} className={table.name === sheet ? 'active' : ''} aria-current={table.name === sheet ? 'page' : undefined} href={filterHref(profitTrendHref(sheet))}>{sheet.replace(' Profit Trend', '')}</Link>)}</div></div>}
        {table.name === 'Total Orders' && <div className="sales-order-type-filter" role="group" aria-label="Filter Total Orders">
          {[['', 'All', 'all'], ['actual', 'Actual orders', 'actual'], ['cancelled', 'Cancelled', 'cancelled'], ['refund-return', 'Refund / Return', 'refund-return'], ['fba', 'FBA', 'fba'], ['fbm', 'FBM', 'fbm']].map(([value, label, countKey]) => { const selected = (new URLSearchParams(detailQuery).get('filter') || '') === value; return <Link key={value || 'all'} href={orderTypeHref(value)} className={selected ? 'active' : ''} aria-current={selected ? 'page' : undefined}>{label} ({table.filterCounts?.[countKey] ?? (selected ? table.total : 0)})</Link>; })}
        </div>}
        {table.name === 'Listing_Snapshots' && <div className="sales-order-type-filter" role="group" aria-label="Filter listings">
          {[[ '', 'All', 'all' ], ['active-listings', 'Active', 'active-listings'], ['inactive-listings', 'Inactive', 'inactive-listings'], ['stock-in', 'In Stock', 'stock-in'], ['stock-out', 'Out of Stock', 'stock-out']].map(([value, label, countKey]) => { const selected = (new URLSearchParams(detailQuery).get('filter') || '') === value; return <Link key={value || 'all'} href={detailFilterHref(value)} className={selected ? 'active' : ''} aria-current={selected ? 'page' : undefined}>{label} ({table.filterCounts?.[countKey] ?? (selected ? table.total : 0)})</Link>; })}
        </div>}
        {['Daily Sales', 'Weekly Sales', 'Monthly Sales', 'Daily Product Sales', 'Monthly Product Sales'].includes(table.name) && <div className="sales-order-type-filter" role="group" aria-label="Filter sales metrics">
          {[[ '', 'All', 'all' ], ['total-sales', 'Total Sales', 'total-sales'], ['net-sales', 'Net Sales', 'net-sales'], ['shipping', 'Shipping', 'shipping'], ['promotions', 'Promotions', 'promotions'], ['taxes', 'Taxes', 'taxes']].map(([value, label, countKey]) => { const selected = (new URLSearchParams(detailQuery).get('filter') || '') === value; return <Link key={value || 'all'} href={detailFilterHref(value)} className={selected ? 'active' : ''} aria-current={selected ? 'page' : undefined}>{label} ({table.filterCounts?.[countKey] ?? (selected ? table.total : 0)})</Link>; })}
        </div>}
        {table.name === 'Total Orders' && table.rows.some(row => row[17] === 'Unclassified') && <p className="sales-order-type-note">Amazon refund data doesn’t fully cover this date range. Unmatched orders are marked Unclassified and aren’t included in Actual or Refund / Return filters.</p>}
        <p className="sales-detail-count">{table.total.toLocaleString()} rows · {table.columns.length} columns{table.name === 'Total Orders' && ' · order-item rows (not distinct order count) · scroll horizontally to see all columns'}{table.name === 'Product_Performance' && ` · Provisional profit = revenue after promotions minus estimated ${rateLabel}/unit handling. Excludes purchase costs, Amazon fees, refunds and other costs.`}</p>
        {profitTrendSheets.includes(table.name) && <SalesProfitTrendChart columns={table.columns} rows={table.chartRows || table.rows} interval={table.name.replace(' Profit Trend', '')} />}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard scrolling for wide tables. */}
        <div className="account-health-table-wrap sales-detail-scroll" role="region" aria-label="Sales and profit detail table" tabIndex={0}><table className="account-health-table account-health-sheet-table sales-detail-table"><thead><tr>{table.columns.map((column, i) => <th key={i} scope="col" className={detailColumn(column)}>{column}</th>)}</tr></thead><tbody>{table.rows.length ? table.rows.map((row, i) => <tr key={i}>{table.columns.map((heading, c) => <td key={c} className={detailColumn(heading)}>{detailColumn(heading) === 'detail-status' ? <span className={/cancel/i.test(String(row[c])) ? 'sales-status cancelled' : 'sales-status'}>{detailValue(row[c], heading, row, table.columns)}</span> : detailValue(row[c], heading, row, table.columns)}</td>)}</tr>) : <tr><td colSpan={table.columns.length}>No saved Amazon records match this view. Pull latest from Amazon to refresh.</td></tr>}</tbody></table></div><nav className="account-health-pagination" aria-label="Sheet pagination"><button disabled={table.page <= 1 || loading} onClick={() => { setLoading(true); setPage(table.page - 1); }}>Previous</button><span>Page {table.page} of {table.pages}</span><button disabled={table.page >= table.pages || loading} onClick={() => { setLoading(true); setPage(table.page + 1); }}>Next</button></nav></>}
    </> : summary && <>
      <div className="sales-marketplace-toolbar">
        <div>
          <h2>Sales &amp; profit by platform</h2>
          {marketplace !== 'Amazon' && marketplace !== 'All Platforms' && <span className="sales-marketplace-period">Sample data</span>}
        </div>
        <div className="sales-marketplace-switch" role="group" aria-label="Sales platform">
          {MARKETPLACE_VIEWS.map(platform => (
            <button key={platform} type="button" aria-pressed={platform === marketplace} onClick={() => setMarketplace(platform)}>
              {platform === 'All Platforms' ? <><LayoutGrid size={15} aria-hidden="true" />All Platforms</> : platformLogo(platform)}
            </button>
          ))}
        </div>
      </div>
      <div className="account-health-table-wrap sales-profit-kpi-table-wrap" role="region" aria-label={`${marketplace} sales and profit comparison`} tabIndex={0}>
        <table className={`account-health-table sales-profit-kpi-table${marketplace === 'All Platforms' ? ' sales-marketplace-overview' : ''}`}>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Metric</th>
              {marketplace === 'All Platforms' ? MARKETPLACES.map(platform => (
                <th key={platform} scope="col">
                  {platformLogo(platform)}
                  {platform !== 'Amazon' && <span className="sales-marketplace-period">Sample data</span>}
                </th>
              )) : <>
                <th scope="col">Current period</th>
                <th scope="col">Previous period</th>
                <th scope="col">Difference</th>
                <th scope="col">Change</th>
              </>}
            </tr>
          </thead>
        {metricGroups.map(group => <tbody key={group.title}>
          {group.metrics.map((metric, index) => {
            const name = labels[metric.label] || metric.label;
            const groupHeader = index === 0 && <th scope="rowgroup" className="sales-metric-group" rowSpan={group.metrics.reduce((count, item) => count + 1 + (expandedRowCounts[item.label] ?? 0), 0)}>{group.title}</th>;
            return <Fragment key={metric.label}>
          <tr className={metric.label === 'Provisional Profit' ? 'sales-highlight-profit' : ['Total Orders', 'Ordered Sales (Gross)', 'Active Listings', 'Units Sold'].includes(metric.label) ? 'sales-total-orders-row' : ''}>{groupHeader}<th scope="row">{metric.label === 'Total Orders' ? <><button className="sales-orders-expander" type="button" aria-label={`${ordersExpanded ? 'Collapse' : 'Expand'} order breakdown`} aria-expanded={ordersExpanded} onClick={() => setOrdersExpanded(open => !open)} />{metricLink(target(metric.label), name)}</> : metric.label === 'Ordered Sales (Gross)' ? <><button className="sales-orders-expander" type="button" aria-label={`${salesExpanded ? 'Collapse' : 'Expand'} sales breakdown`} aria-expanded={salesExpanded} onClick={() => setSalesExpanded(open => !open)} />{metricLink(target(metric.label), name)}</> : metric.label === 'Active Listings' ? <><button className="sales-orders-expander" type="button" aria-label={`${listingsExpanded ? 'Collapse' : 'Expand'} listing breakdown`} aria-expanded={listingsExpanded} onClick={() => setListingsExpanded(open => !open)} />{metricLink(target(metric.label), name)}</> : metric.label === 'Units Sold' ? <><button className="sales-orders-expander" type="button" aria-label={`${unitsExpanded ? 'Collapse' : 'Expand'} unit sales breakdown`} aria-expanded={unitsExpanded} onClick={() => setUnitsExpanded(open => !open)} />{name}</> : metric.label === 'Provisional Profit' ? metricLink(target('Total Profit'), name) : name}</th>{comparisonCells(metric)}</tr>
          {metric.label === 'Total Orders' && ordersExpanded && orderBreakdown.map(item => <tr key={item.label} className={`sales-order-subrow${item.label === 'Cancelled Orders' ? ' sales-kpi-cancelled' : ''}`}><th scope="row">{metricLink(orderTypeHref(item.filter), labels[item.label] || item.label)}</th>{comparisonCells(item.metric)}</tr>)}
          {metric.label === 'Ordered Sales (Gross)' && salesExpanded && salesBreakdown.map(item => <tr key={item.label} className="sales-order-subrow">
            <th scope="row">{item.label === 'Handling Charges' ? metricLink(target(item.label), item.display) : item.display}</th>
            {item.label === 'Refunds (Posted USD)' ? <><td>N/A</td><td>N/A</td><td>N/A</td><td>N/A</td></> : comparisonCells(item.metric)}
          </tr>)}
          {metric.label === 'Active Listings' && listingsExpanded && listingBreakdown.map(item => <tr key={item.label} className="sales-order-subrow"><th scope="row">{/^Active (FBA|FBM)|Unknown Fulfillment/.test(item.label) ? item.display : metricLink(target(item.label), item.display)}</th>{comparisonCells(item.metric)}</tr>)}
          {metric.label === 'Units Sold' && unitsExpanded && unitsBreakdown.map(item => <tr key={item.label} className="sales-order-subrow"><th scope="row">{item.display}</th>{comparisonCells(item.metric)}</tr>)}
          {metric.label === 'Ordered Sales (Gross)' && salesExpanded && <tr className="sales-order-subrow"><th scope="row">Total Cost (Estimated)</th>{comparisonCells(estimatedCostMetric)}</tr>}
          {metric.label === 'Ordered Sales (Gross)' && salesExpanded && costBreakdown.map(item => <tr key={item.label} className="sales-order-subrow"><th scope="row">{item.href ? metricLink(item.href, item.label) : labels[item.label] || item.label}</th>{comparisonCells(item.metric)}</tr>)}
            </Fragment>;
          })}
        </tbody>)}
        {remainingMetrics.length > 0 && <tbody>{remainingMetrics.map((metric, index) => <tr key={metric.label}>
          {index === 0 && <th scope="rowgroup" className="sales-metric-group" rowSpan={remainingMetrics.length}>Other metrics</th>}
          <th scope="row">{labels[metric.label] || metric.label}</th>{comparisonCells(metric)}
        </tr>)}</tbody>}
        </table>
      </div>
    </>}
    {!details && (summary || error) && <SalesProfitShipmentDemand refresh={refresh} endDate={endDate} fulfillment={
      summary && metrics.some(metric => metric.label === 'FBA orders' || metric.label === 'FBM orders')
        ? <SalesProfitFulfillmentChart metrics={metrics} period={summary.period} previousPeriod={summary.previousPeriod} />
        : null
    } />}
  </section>;
}





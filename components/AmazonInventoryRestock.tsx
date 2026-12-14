'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, Boxes, Download, RefreshCw, Search, Truck } from 'lucide-react';
import { defaultRestockTriggerRate, restockRecommendation } from '../services/inventoryRestock.mjs';
import { GlobalDateRangeFilter, useGlobalDateRange } from './GlobalDateRange';

import { SettingsDateRange, type SettingsRange } from './SettingsDateRange';

const defaultTrigger = String(defaultRestockTriggerRate);
const storageKey = 'cdc-restock-percentages';
const rangeStorageKey = 'cdc-restock-settings-by-range';
const pageSize = 50;
const safetyStockRate = 0.10;
const validRate = (value: string) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100;
const display = (value: number | null) => value == null ? '—' : value.toLocaleString();
const inventoryCurrency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

type StockRow = {
  sku: string;
  asin?: string;
  title?: string;
  brand?: string | { value?: string }[] | null;
  available: number | null;
  inbound: number | null;
  reserved: number | null;
  recommendedShipIn?: number | null;
  recommendedAction?: string | null;
  fulfillment: string;
  listingStatus: string;
  periodUnits?: number | null;
  t7?: number | null;
  t30?: number | null;
  t60?: number | null;
  t90?: number | null;
};

export type InventoryDetail = 'sku-detail' | 'inventory-health' | 'restock-detail' | 'top-moving' | 'slow-moving' | 'shipment-demand';
type DetailRow = StockRow & { recommendation: ReturnType<typeof restockRecommendation> | null };

const restockStatusOptions = [
  ['all', 'All statuses'],
  ['needed', 'Restock needed'],
  ['healthy', 'Healthy (above trigger)'],
  ['zero', 'Trigger met, zero to order'],
  ['unavailable', 'Status unavailable'],
] as const;
const restockBrands = [
  { id: 'cdcjewellery', label: 'CDC Jewellery', catalogNames: ['cdcjewellery', 'cdcjewelry', 'centraldiamondcenter'] },
  { id: 'heatequaliser', label: 'Heat Equaliser', catalogNames: ['heatequaliser', 'heatequalizer'] },
];
type RestockBrand = typeof restockBrands[number];

function matchesRestockBrand(row: StockRow, brand: RestockBrand | undefined) {
  if (!brand) return true;
  const names = Array.isArray(row.brand) ? row.brand.map(item => item.value || '') : [row.brand || ''];
  return names.some(name => brand.catalogNames.includes(name.toLowerCase().replace(/[^a-z]/g, '')));
}

type RestockStatusFilter = typeof restockStatusOptions[number][0];

function matchesRestockStatus({ recommendation: plan }: DetailRow, status: RestockStatusFilter) {
  switch (status) {
    case 'all': return true;
    case 'needed': return (plan?.orderQuantity ?? 0) > 0;
    case 'healthy': return plan?.needed === false;
    case 'zero': return plan?.needed === true && plan.orderQuantity === 0;
    case 'unavailable': return plan?.needed == null;
  }
}

type ExportTable = { name: string; columns: string[]; records: (string | number | null | undefined)[][] };

function InventoryDetailSheet({ sheet, month, filter, brand, rows: allRows, demand, exportAction }: {
  sheet: InventoryDetail; month: string; filter?: string; brand?: RestockBrand; rows: DetailRow[]; demand: Snapshot['demand'];
  exportAction: (table: ExportTable) => React.ReactNode;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const product = (row: DetailRow) => [row.title || row.sku, row.sku, row.asin || '—'];
  const needle = search.trim().toLowerCase();
  const matchesSearch = (row: DetailRow) => !needle || Boolean(row.asin?.toLowerCase().includes(needle));
  const rows = needle ? allRows.filter(matchesSearch) : allRows;
  const planStatus = (row: DetailRow) => {
    const plan = row.recommendation;
    if (plan?.needed == null) return 'Unavailable';
    if (!plan.needed) return 'Above trigger';
    return plan.orderQuantity === 0 ? 'Trigger met, zero to order' : 'Restock needed';
  };
  const stockStatus = (row: DetailRow) => row.available == null ? 'Unavailable' : row.available === 0 ? 'Out of stock' : 'In stock';
  const identified = ['Product', 'SKU', 'ASIN'];
  let title: string;
  let columns: string[];
  let records: (string | number | null | undefined)[][];
  switch (sheet) {
    case 'top-moving': {
      title = 'Top Moving Products';
      columns = [...identified, '30-day units shipped', '90-day units shipped', 'Rank (90-day)', 'Amazon Action', 'Amazon Status'];
      const ranked = allRows.filter(row => (row.t90 ?? 0) > 0).sort((a, b) => (b.t90 ?? 0) - (a.t90 ?? 0));
      let rank = 0;
      records = ranked.flatMap((row, index) => {
        if (row.t90 !== ranked[index - 1]?.t90) rank = index + 1;
        return matchesSearch(row) ? [[...product(row), row.t30, row.t90, rank, row.recommendedAction, row.listingStatus]] : [];
      });
      break;
    }
    case 'slow-moving':
      title = 'Slow / Non-Moving Products';
      columns = [...identified, 'Available units', '30-day units shipped', 'Status'];
      records = rows.filter(row => (row.available ?? 0) > 0 && row.t30 != null && row.t30 <= 5)
        .sort((a, b) => (a.t30 ?? 0) - (b.t30 ?? 0) || (b.t90 ?? 0) - (a.t90 ?? 0) || (b.available ?? 0) - (a.available ?? 0))
        .map(row => [...product(row), row.available, row.t30, row.t30 === 0 ? 'No shipments' : 'Slow moving']);
      break;
    case 'shipment-demand':
      title = 'Rolling Shipment Demand';
      columns = ['Window', 'Units shipped', 'Returns', 'Cancelled orders'];
      records = (demand?.windows ?? []).map(window => [`Last ${window.days} days`, window.shipped, 'Unavailable', window.cancelled])
        .filter(([label]) => String(label).toLowerCase().includes(needle));
      break;
    case 'restock-detail':
      title = [brand?.label, 'Restock Detail', filter === 'needed' ? 'Restock Needed' : undefined].filter(Boolean).join(' · ');
      columns = [...identified, 'Available', 'Inbound', 'Reserved', 'Safety Stock Qty', 'Net Available',
        ...(filter === 'needed' ? [] : ['Same month last year', 'Target stock']),
        'Reorder trigger / MOQ', 'Recommended order', 'Status'];
      records = rows.filter(row => filter !== 'needed' || matchesRestockStatus(row, 'needed'))
        .sort((a, b) => Number(b.recommendation?.needed === true) - Number(a.recommendation?.needed === true)
          || (b.recommendation?.orderQuantity ?? 0) - (a.recommendation?.orderQuantity ?? 0)
          || (b.periodUnits ?? 0) - (a.periodUnits ?? 0))
        .map(row => {
          const monthlyAverage = row.t90 == null ? null : row.t90 / 3;
          const netAvailable = row.available == null || row.inbound == null ? null : row.available + row.inbound;
          return [...product(row), row.available, row.inbound, row.reserved,
            monthlyAverage == null ? null : Math.ceil(monthlyAverage * safetyStockRate), netAvailable,
            ...(filter === 'needed' ? [] : [row.periodUnits, row.recommendation?.quantity]), row.recommendation?.trigger,
            row.recommendation?.orderQuantity, planStatus(row)];
        });
      break;
    default: {
      const health = sheet === 'inventory-health';
      const stockFilters: Record<string, { label: string; match: (row: DetailRow) => boolean }> = {
        available: { label: 'Reported Stock', match: row => row.available != null },
        reserved: { label: 'Reported Reserved Stock', match: row => row.reserved != null },
        healthy: { label: 'Healthy', match: row => row.recommendation?.needed === false },
        'in-stock': { label: 'In Stock', match: row => (row.available ?? 0) > 0 },
        'out-of-stock': { label: 'Out of Stock', match: row => row.available === 0 },
      };
      const active = health && filter && Object.hasOwn(stockFilters, filter) ? stockFilters[filter] : null;
      title = health ? `Inventory Health${active ? ` · ${active.label}` : ''}` : 'SKU Detail';
      if (health && filter === 'available') {
        columns = ['SKU', 'ASIN', 'Available', 'Inbound', 'Reserved', 'Stock status'];
        records = rows.filter(row => row.available != null).map(row =>
          [row.sku, row.asin, row.available, row.inbound, row.reserved, stockStatus(row)]);
        break;
      }
      columns = [...identified, 'Fulfillment', 'Available', 'Inbound', 'Reserved',
        ...(health ? [] : ['Recommended Ship-In Qty', 'Recommended Action']), 'Stock status', 'Listing status'];
      records = rows.filter(row => !active || active.match(row)).map(row =>
        [...product(row), row.fulfillment, row.available, row.inbound, row.reserved,
          ...(health ? [] : [row.recommendedShipIn, row.recommendedAction]), stockStatus(row), row.listingStatus]);
    }
  }
  const pageCount = Math.max(1, Math.ceil(records.length / pageSize));
  const current = Math.min(page, pageCount);
  const skuDetail = sheet === 'sku-detail';
  const restockDetail = sheet === 'restock-detail';
  const reportedStock = sheet === 'inventory-health' && filter === 'available';
  const shipmentDemand = sheet === 'shipment-demand';
  const tableClassName = skuDetail ? 'inventory-sku-table'
    : restockDetail ? `inventory-restock-detail-table${filter === 'needed' ? ' inventory-restock-needed-table' : ''}`
    : reportedStock ? 'inventory-reported-stock-table' : undefined;
  const searchField = <label><span className="inventory-search-field">
    <Search size={16} aria-hidden="true" />
    <input type="search" aria-label={shipmentDemand ? 'Search shipment windows' : 'Search by ASIN'} placeholder={shipmentDemand ? 'Search shipment windows' : 'ASIN'} value={search} onChange={event => {
      setSearch(event.target.value);
      setPage(1);
    }} />
  </span></label>;
  return <>
    <div className="inventory-toolbar">
      <Link className="account-health-back" href={`/amazon/inventory?month=${month}`}>← Back to Inventory &amp; Restock</Link>
      {sheet === 'restock-detail' && <Link className="secondary" href={`/amazon/inventory?view=restock&month=${month}${brand ? `&brand=${brand.id}` : ''}`}>Open restock planner</Link>}
    </div>
    {shipmentDemand && <p>Shipped orders grouped by purchase date{demand?.asOf ? ` through ${demand.asOf}` : ''}. Returns are unavailable in the saved report.</p>}
    <OverviewTable title={title} columns={columns} tableClassName={tableClassName} action={
      <div className="inventory-restock-controls inventory-detail-table-actions">
        <div className="inventory-header-search">{searchField}</div>
        {exportAction({ name: 'Inventory Detail', columns, records })}
      </div>}>
      {records.slice((current - 1) * pageSize, current * pageSize).map((row, index) => <tr key={index}>
        {row.map((value, column) => <td key={column}>{typeof value === 'number' ? display(value) : value || '—'}</td>)}
      </tr>)}
      {!records.length && <tr><td colSpan={columns.length}>No saved records match this view.</td></tr>}
    </OverviewTable>
    {pageCount > 1 && <nav className="account-health-pagination" aria-label="Detail pagination">
      <button type="button" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button>
      <span>Page {current} of {pageCount} · {display(records.length)} rows</span>
      <button type="button" disabled={current === pageCount} onClick={() => setPage(current + 1)}>Next</button>
    </nav>}
  </>;
}
type Snapshot = {
  rows: StockRow[];
  demand?: {
    asOf: string;
    top: (StockRow & { t90: number })[] | null;
    slow: (StockRow & { t30: number })[] | null;
    windows: { days: number; shipped: number | null; cancelled: number | null }[];
    selectedRange?: { shipped: number | null; cancelled: number | null };
  } | null;
  periodStart?: string;
  periodEnd?: string;
  periodCovered?: boolean;
  inventoryUpdatedAt?: string;
  inventoryCostUsd?: number | null;
  catalogUpdatedAt?: string;
};

function OverviewTable({ title, columns, children, action, href, tableClassName }: { title: string; columns: string[]; children: React.ReactNode; action?: React.ReactNode; href?: string; tableClassName?: string }) {
  return <section className="inventory-overview-card">
    <header className="inventory-section-head"><h2>{href ? <Link className="inventory-detail-link" href={href}>{title}</Link> : title}</h2>{action}</header>
    <div className="account-health-table-wrap" role="region" aria-label={title} tabIndex={0}>
      <table className={tableClassName ? `account-health-table ${tableClassName}` : 'account-health-table'}>
        <thead><tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  </section>;
}

export default function AmazonInventoryRestock({ initialRestock = false, initialMonth, initialBrand, initialNeeded, detail, detailFilter }: {
  initialRestock?: boolean; initialMonth?: string; initialBrand?: string; initialNeeded?: boolean; detail?: InventoryDetail; detailFilter?: string;
}) {
  const [restock, setRestock] = useState(initialRestock);
  const [planningMonth] = useState(() => initialMonth && /^[2-9]\d{3}-(0[1-9]|1[0-2])$/.test(initialMonth) ? initialMonth : new Date().toISOString().slice(0, 7));
  const { startDate, endDate, applyDateRange } = useGlobalDateRange();
  const datePattern = /^[2-9]\d{3}-(0[1-9]|1[0-2])-\d{2}$/;
  const asOf = datePattern.test(startDate) && datePattern.test(endDate) && startDate <= endDate ? endDate : '';
  const month = asOf ? asOf.slice(0, 7) : planningMonth;
  const inventoryDetailUrl = (sheet: InventoryDetail, detailMonth: string, filter?: string, brand?: string) =>
    '/amazon/inventory/details?' + new URLSearchParams({
      sheet, month: detailMonth, ...(asOf ? { startDate, endDate: asOf } : {}), ...(filter ? { filter } : {}), ...(brand ? { brand } : {}),
    });
  const [savedSettings, setSavedSettings] = useState<Record<string, string>>({});
  const [defaultTriggerRate, setDefaultTriggerRate] = useState(defaultTrigger);
  const triggerRate = savedSettings[startDate + ':' + asOf] ?? defaultTriggerRate;
  const validRates = validRate(triggerRate);
  const [brand, setBrand] = useState(() => restockBrands.find(option => option.id === initialBrand)?.id ?? '');
  const selectedBrand = restockBrands.find(option => option.id === brand);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<RestockStatusFilter>(initialNeeded ? 'needed' : 'all');
  const [showCalculations, setShowCalculations] = useState(false);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const [settingsRange, setSettingsRange] = useState<SettingsRange | null>(null);
  const [draft, setDraft] = useState(triggerRate);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [pullStarted, setPullStarted] = useState(0);
  const [pullMessage, setPullMessage] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const plannerButton = useRef<HTMLButtonElement>(null);
  const params = new URLSearchParams({ month, overview: '1', ...(asOf ? { asOf, startDate } : {}) }).toString();
  const key = `${params}:${refresh}`;
  const [result, setResult] = useState<{ key: string; data?: Snapshot; error?: string } | null>(null);
  const data = result?.key === key ? result.data : undefined;
  const error = result?.key === key ? result.error : undefined;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore browser-only settings after hydration.
      setDefaultTriggerRate(typeof saved?.moq === 'string' && validRate(saved.moq) ? saved.moq : defaultTrigger);
      const stored = JSON.parse(localStorage.getItem(rangeStorageKey) || '{}');
      const triggers: Record<string, string> = {};
      for (const [range, value] of Object.entries(stored || {})) {
        const rate = typeof value === 'string' ? value : (value as { rates?: { moq?: unknown } } | null)?.rates?.moq;
        if (typeof rate === 'string' && validRate(rate)) triggers[range] = rate;
      }
      setSavedSettings(triggers);
    } catch { /* Defaults are available if browser storage is disabled. */ }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/amazon/inventory-restock?' + params, {
      cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
    }).then(async response => {
      const body = await response.json();
      if (!response.ok) throw Error(body.error || 'Could not load Amazon data.');
      if (!controller.signal.aborted) setResult({ key, data: body });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ key, error: error.message || 'Could not load Amazon data.' });
    });
    return () => controller.abort();
  }, [key, params]);

  useEffect(() => {
    const reload = () => setRefresh(value => value + 1);
    window.addEventListener('cdc-data-updated', reload);
    return () => window.removeEventListener('cdc-data-updated', reload);
  }, []);

  useEffect(() => {
    if (!pullStarted) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let sawRunning = false;
    async function poll() {
      try {
        const response = await fetch('/api/amazon/sync-state', {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!response.ok) throw Error('Status unavailable');
        const status = await response.json();
        if (controller.signal.aborted) return;
        if (status.syncStatus === 'running') {
          sawRunning = true;
          setPullMessage('Pulling Amazon inventory and orders…');
        } else if (Date.parse(status.lastFinishedAt) >= pullStarted - 5000) {
          setPullStarted(0);
          setRefresh(value => value + 1);
          setPullMessage(status.syncStatus === 'complete' ? 'Amazon pull complete. Reloading saved data…' : 'Amazon pull finished with some jobs incomplete. Showing the latest saved data.');
          return;
        } else if (status.syncStatus === 'interrupted' && (sawRunning || Date.parse(status.lastStartedAt) >= pullStarted - 5000)) {
          setPullStarted(0);
          setPullMessage('The Amazon pull was interrupted. Use Pull Amazon to retry.');
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      if ((!sawRunning && Date.now() - pullStarted > 90000) || Date.now() - pullStarted > 60 * 60 * 1000) {
        setPullStarted(0);
        setPullMessage('Could not confirm the pull status. Check the Amazon sync indicator.');
        return;
      }
      timer = setTimeout(poll, 5000);
    }
    timer = setTimeout(poll, 3000);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [pullStarted]);

  async function pullAmazon() {
    const started = Date.now();
    setPullStarted(started);
    setPullMessage('Starting Amazon pull…');
    try {
      const response = await fetch('/api/amazon/sync', { method: 'POST', signal: AbortSignal.timeout(15000) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Could not start the Amazon pull.');
      setPullMessage(result.status === 'running' ? 'An Amazon pull is already running…' : 'Pulling Amazon inventory and orders…');
    } catch (error) {
      setPullStarted(0);
      setPullMessage(error instanceof Error ? error.message : 'Could not start the Amazon pull.');
    }
  }

  async function exportExcel(table?: ExportTable) {
    if (!data || !validRates) return;
    setExporting(true);
    setExportError('');
    try {
      const XLSX = await import('xlsx');
      if (table) {
        const workbook = XLSX.utils.book_new();
        const worksheet = XLSX.utils.aoa_to_sheet([table.columns, ...table.records]);
        worksheet['!autofilter'] = { ref: worksheet['!ref']! };
        XLSX.utils.book_append_sheet(workbook, worksheet, table.name);
        XLSX.writeFile(workbook, `${table.name.replaceAll(' ', '_')}_${month}.xlsx`, { compression: true });
        return;
      }
      const { inventoryRestockWorkbook } = await import('../services/inventoryRestockWorkbook.mjs');
      const workbook = inventoryRestockWorkbook(data, month, Number(triggerRate));
      XLSX.writeFile(workbook, `Inventory_Restock_Standard_Report_${month}.xlsx`, { compression: true });
    } catch {
      setExportError('Excel export failed. Try again.');
    } finally {
      setExporting(false);
    }
  }

  function openPlanningSettings() {
    setSettingsRange(null);
    settingsDialog.current?.showModal();
  }

  function choosePlanningRange(range: SettingsRange) {
    setDraft(savedSettings[range.startDate + ':' + range.endDate] ?? defaultTriggerRate);
    setSettingsRange(range);
  }

  const validDraft = validRate(draft);

  function savePlanningSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settingsRange || !validDraft) return;
    const { startDate, endDate } = settingsRange;
    const next = { ...savedSettings, [startDate + ':' + endDate]: draft };
    setSavedSettings(next);
    applyDateRange(startDate, endDate);
    setPage(1);
    try { localStorage.setItem(rangeStorageKey, JSON.stringify(next)); } catch { /* In-session edits still work. */ }
    settingsDialog.current?.close();
  }

  const rows = (data?.rows ?? []).map(row => ({
    ...row,
    recommendation: restockRecommendation(row.available, row.periodUnits, Number(triggerRate)),
  }));
  const needle = query.trim().toLowerCase();
  const filtered = rows.filter(row => matchesRestockBrand(row, restock ? selectedBrand : undefined) && (!restock || matchesRestockStatus(row, statusFilter))
    && row.asin?.toLowerCase().includes(needle));
  if (restock) filtered.sort((a, b) =>
    (b.recommendation?.orderQuantity ?? 0) - (a.recommendation?.orderQuantity ?? 0)
    || Number(b.recommendation?.needed === true) - Number(a.recommendation?.needed === true));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visibleRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const knownStock = rows.filter(row => row.available != null);
  const sum = (field: 'available' | 'inbound' | 'reserved') => {
    const known = rows.filter(row => row[field] != null);
    return known.length ? known.reduce((total, row) => total + (row[field] ?? 0), 0) : null;
  };
  const title = restock ? 'Restock' : 'Inventory';
  const knownPlans = rows.filter(row => row.recommendation?.needed != null);
  const restockCount = knownPlans.filter(row => matchesRestockStatus(row, 'needed')).length;
  const outOfStock = knownStock.filter(row => row.available === 0).length;
  const priorityBrand = selectedBrand ?? restockBrands[0];
  const brandPlans = knownPlans.filter(row => matchesRestockBrand(row, priorityBrand));
  const priorities = brandPlans.filter(row => matchesRestockStatus(row, 'needed')).sort((a, b) =>
    (b.recommendation?.orderQuantity ?? 0) - (a.recommendation?.orderQuantity ?? 0)
    || (b.periodUnits ?? 0) - (a.periodUnits ?? 0)).slice(0, 5);
  const demand = data?.demand;
  const snapshotDate = data?.inventoryUpdatedAt?.slice(0, 10);
  const catalogDate = data?.catalogUpdatedAt?.slice(0, 10);
  const rangeSummary = asOf && data && <p className="inventory-overview-note">
    {demand?.selectedRange?.shipped == null
      ? demand?.asOf && startDate > demand.asOf ? `No shipment history for these dates. Saved orders run through ${demand.asOf}.` : 'Saved Amazon orders do not cover the full selected range.'
      : (detail || restock) ? `${display(demand.selectedRange.shipped)} units shipped · ${display(demand.selectedRange.cancelled)} cancelled orders in the selected range.` : null}
    {' '}Planning month {month}.
  </p>;
  const availableUnits = sum('available');
  const riskTone = restockCount > 0 ? 'red' : 'green';
  const riskStatus = restockCount > 0 ? 'Restock needed' : 'No orders suggested';
  const metrics = [
    { label: 'Total SKUs', value: rows.length, detail: catalogDate ? `Catalog · ${catalogDate}` : 'Latest catalog', tone: 'blue' },
    { label: 'SKUs to restock', value: knownPlans.length ? restockCount : null, detail: month, status: riskStatus, tone: riskTone },
    { label: 'Reserved units', value: sum('reserved'), detail: snapshotDate ? `FBA snapshot · ${snapshotDate}` : 'Latest FBA snapshot', tone: 'amber' },
    { label: 'Available units', value: availableUnits, tone: availableUnits === 0 ? 'red' : 'green' },
    { label: 'Inventory Cost', value: data?.inventoryCostUsd ?? null, detail: 'Available units × SKU unit cost', tone: 'blue', currency: true },
  ];
  const headings = ['Product', 'Recommended order', 'Status', 'Available', 'Reorder trigger / MOQ', ...(showCalculations ? ['Same month last year', 'Target stock'] : [])];
  function plannerValues(row: DetailRow) {
    const plan = row.recommendation;
    const status = plan?.needed == null ? 'Unavailable' : !plan.needed ? 'Above trigger' : plan.orderQuantity === 0
      ? 'Trigger met · 0 to order' : plan.orderQuantity == null ? 'Trigger met · quantity unavailable' : 'Restock needed';
    return [plan?.orderQuantity, status, row.available, plan?.trigger,
      ...(showCalculations ? [row.periodUnits, plan?.quantity] : [])];
  }
  function exportCurrentView() {
    return exportExcel(restock ? {
      name: 'Restock Planner',
      columns: [headings[0], 'SKU', 'ASIN', ...headings.slice(1)],
      records: filtered.map(row => [row.title || row.sku, row.sku, row.asin, ...plannerValues(row)]),
    } : undefined);
  }
  const metricLinks: Record<string, string> = {
    'Reserved units': inventoryDetailUrl('inventory-health', month, 'reserved'),
    'Total SKUs': inventoryDetailUrl('sku-detail', month),
    'Available units': inventoryDetailUrl('inventory-health', month, 'available'),
    'SKUs to restock': inventoryDetailUrl('restock-detail', month, 'needed'),
  };

  if (detail) return <section className={`inventory-restock-panel inventory-detail-panel${detail === 'sku-detail' ? ' inventory-sku-detail' : ''}${detail === 'restock-detail' ? ' inventory-restock-detail' : ''}`} aria-label="Inventory details">
    <div className="inventory-toolbar inventory-detail-actions">
      <GlobalDateRangeFilter showProducts={false} />
    </div>
    {rangeSummary}
    {exportError && <p role="alert">{exportError}</p>}
    {data ? <InventoryDetailSheet sheet={detail} month={month} filter={detailFilter} brand={selectedBrand} rows={detail === 'restock-detail' && selectedBrand ? rows.filter(row => matchesRestockBrand(row, selectedBrand)) : rows} demand={demand} exportAction={table =>
      <button type="button" className="account-health-export dashboard-export-button" disabled={!validRates || exporting} onClick={() => exportExcel(table)}><Download size={14} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export Excel'}</button>
    } /> : <>
      <Link className="account-health-back" href={`/amazon/inventory?month=${month}`}>← Back to Inventory &amp; Restock</Link>
      {error ? <p role="alert">{error}</p> : <p role="status">Loading Amazon inventory details…</p>}
    </>}
  </section>;

  return <section className="inventory-restock-panel" aria-label="Inventory &amp; Restock">
    <div className="inventory-toolbar inventory-detail-actions">
      <GlobalDateRangeFilter showProducts={false} />
    </div>
    {rangeSummary}
    <div className="inventory-toolbar">
      <div className="segments inventory-view-switch" role="group" aria-label="Inventory and restock views">
        {[false, true].map(view => <button className={restock === view ? 'active' : undefined} ref={view ? plannerButton : undefined} key={String(view)} type="button" aria-pressed={restock === view} onClick={() => {
          if (restock === view) return;
          setRestock(view);
          setPage(1);
        }}>{view ? <Truck size={16} aria-hidden="true" /> : <Boxes size={16} aria-hidden="true" />}{view ? 'Restock planner' : 'Inventory overview'}</button>)}
      </div>
      <div className="inventory-toolbar-actions">
        {restock && <button type="button" className="secondary" aria-haspopup="dialog"
          aria-controls="restock-planning-settings" onClick={openPlanningSettings}>
          Planning settings
        </button>}
        <button type="button" className="account-health-export dashboard-export-button" disabled={Boolean(pullStarted)} onClick={pullAmazon}><RefreshCw size={14} aria-hidden="true" />{pullStarted ? 'Pulling Amazon…' : 'Pull Amazon'}</button>
        <button type="button" className="account-health-export dashboard-export-button" disabled={!data || !validRates || exporting} onClick={exportCurrentView}><Download size={14} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export Excel'}</button>
      </div>
    </div>
    {pullMessage && <p role="status">{pullMessage}</p>}
    {exportError && <p role="alert">{exportError}</p>}
    {restock && <dialog ref={settingsDialog} id="restock-planning-settings" className="restock-settings-dialog" aria-labelledby="restock-settings-title" onClose={() => setSettingsRange(null)}>
      {!settingsRange ? <>
        <header className="inventory-section-head"><h2 id="restock-settings-title">Planning settings</h2></header>
        <SettingsDateRange onContinue={choosePlanningRange} onCancel={() => settingsDialog.current?.close()} />
      </> : <form onSubmit={savePlanningSettings}>
        <header className="inventory-section-head"><h2 id="restock-settings-title">Planning settings</h2><span>Settings saved in this browser</span></header>
        <div className="inventory-restock-controls restock-settings-fields">
          <p className="settings-selected-range">Selected range {settingsRange.startDate} to {settingsRange.endDate}</p>
          <label>Reorder trigger / MOQ<span className="restock-percent-field"><input type="number" required min="0" max="100" step="any" value={draft}
            onChange={event => setDraft(event.target.value)} aria-invalid={!validDraft} /><span aria-hidden="true">%</span></span></label>
        </div>
        <footer className="restock-settings-actions">
          <button type="button" className="secondary" onClick={() => settingsDialog.current?.close()}>Cancel</button>
          <button type="submit" className="primary" disabled={!validDraft}>Apply</button>
        </footer>
      </form>}
    </dialog>}
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Loading Amazon {title.toLowerCase()} data…</p>}
    {data && <>
      {data.periodStart && <p className="inventory-overview-note">The prior-year monthly baseline uses saved sales from {data.periodStart} to {data.periodEnd}.{!data.periodCovered && ' Saved orders do not cover this full comparison period.'}</p>}
      {restock && !data.periodCovered && <p role="status">Saved Amazon order history does not cover the full comparison period.</p>}
      {!restock && <div className="inventory-metrics">
        {metrics.map(({ label, value, detail, status, tone, currency }) => <article key={label} className={`inventory-metric${value == null ? '' : ` inventory-tone-${tone}`}`}>
          <span className="inventory-metric-label">{metricLinks[label] ? <Link className="inventory-metric-link" href={metricLinks[label]}>{label}</Link> : label}</span>
          {metricLinks[label] && <ArrowRight size={14} className="inventory-metric-arrow" aria-hidden="true" />}
          <strong>{currency ? value == null ? 'N/A' : inventoryCurrency.format(value) : display(value)}</strong>
          {(value == null || status || detail) && <div className="inventory-metric-footer">
            <span className="inventory-metric-badge">{value == null ? currency ? 'Requires SKU unit costs' : 'Unavailable' : status || detail}</span>
            {value != null && status && <small>{detail}</small>}
          </div>}
          {label === 'Available units' && <dl className="inventory-stock-summary" aria-label="SKU stock breakdown">
            <div><dt><Link href={inventoryDetailUrl('inventory-health', month, 'healthy')}>Healthy</Link></dt><dd>{display(knownPlans.length ? knownPlans.filter(row => matchesRestockStatus(row, 'healthy')).length : null)}</dd></div>
            <div><dt><Link href={inventoryDetailUrl('inventory-health', month, 'in-stock')}>In stock</Link></dt><dd>{display(knownStock.length ? knownStock.length - outOfStock : null)}</dd></div>
            <div><dt><Link href={inventoryDetailUrl('inventory-health', month, 'out-of-stock')}>Out of stock</Link></dt><dd>{display(knownStock.length ? outOfStock : null)}</dd></div>
          </dl>}
        </article>)}
      </div>}
      {!restock && <>
        <OverviewTable title="Restock priorities" href={inventoryDetailUrl('restock-detail', month, 'needed', priorityBrand.id)} columns={['Product', 'Available', 'Inbound', 'Target stock', 'Reorder trigger / MOQ', 'Recommended order', 'Status']} action={
          <div className="restock-search-actions">
            <select className="restock-status-filter restock-brand-select" aria-label="Restock priority brand" value={priorityBrand.id} onChange={event => setBrand(event.target.value)}>
              {restockBrands.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
            <Link className="secondary" href={'/amazon/inventory?' + new URLSearchParams({ view: 'restock', month, brand: priorityBrand.id, filter: 'needed' })} onClick={event => {
              if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              setBrand(priorityBrand.id);
              setQuery('');
              setStatusFilter('needed');
              setPage(1);
              setRestock(true);
              plannerButton.current?.focus();
            }}>Review restock plan <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        }>
          {priorities.length ? priorities.map(row => <tr key={row.sku}>
            <td><strong>{row.title || row.sku}</strong><small>{row.sku}{row.asin && ` · ${row.asin}`}</small></td>
            <td>{display(row.available)}</td><td>{display(row.inbound)}</td>
            <td>{display(row.recommendation?.quantity ?? null)}</td><td>{display(row.recommendation?.trigger ?? null)}</td>
            <td><strong>{display(row.recommendation?.orderQuantity ?? null)}</strong></td><td><span className="inventory-status inventory-status-warning">Restock needed</span></td>
          </tr>) : <tr><td colSpan={7}>{brandPlans.length ? 'No SKUs need restocking for the selected period.' : 'Restock analysis is unavailable for this brand and period.'}</td></tr>}
        </OverviewTable>
      </>}
      {restock && <>
      <div className="inventory-restock-controls inventory-restock-search">
        <label><span className="inventory-search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search products" value={query} placeholder="ASIN" onChange={event => {
          setQuery(event.target.value);
          setPage(1);
        }} /></span></label>
        <div className="restock-search-actions">
          <select aria-label="Product brand" value={brand} onChange={event => { setBrand(event.target.value); setPage(1); }}>
            <option value="">All brands</option>{restockBrands.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
          <select className="restock-status-filter" aria-label="Restock status" value={statusFilter} onChange={event => {
            setStatusFilter(event.target.value as RestockStatusFilter);
            setPage(1);
          }}>
            {restockStatusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button type="button" className="secondary" aria-expanded={showCalculations} onClick={() => setShowCalculations(value => !value)}>{showCalculations ? 'Hide calculations' : 'Show calculations'}</button>
        </div>
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard scrolling for wide tables. */}
      <div className="account-health-table-wrap inventory-restock-table" role="region" aria-label={`${title} by SKU`} tabIndex={0}>
        <table className="account-health-table">
          <thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
          <tbody>{visibleRows.map(row => {
            const plan = row.recommendation;
            const [order, status, available, trigger, ...calculations] = plannerValues(row);
            const cell = (value: string | number | null | undefined) => typeof value === 'string' ? value : display(value ?? null);
            return <tr key={row.sku}>
              <th scope="row" title={row.title}>{row.title || row.sku}<small>{row.sku}{row.asin && ` · ${row.asin}`}</small></th>
                <td className="restock-order-value">{cell(order)}</td>
                <td><span className={`inventory-status ${plan?.needed == null || (plan.needed && plan.orderQuantity === 0) ? '' : plan.needed ? 'inventory-status-warning' : 'inventory-status-good'}`}>{status}</span></td>
                <td>{cell(available)}</td><td>{cell(trigger)}</td>
                {calculations.map((value, index) => <td key={index}>{cell(value)}</td>)}
            </tr>;
          })}</tbody>
        </table>
        {!filtered.length && <p className="inventory-restock-empty">{!rows.length
          ? 'No saved Amazon inventory or catalog data is available. Run the Amazon sync and refresh.'
          : statusFilter === 'needed' && !needle
            ? 'No SKUs are ready to order for this period.'
            : 'No SKUs match the current filters.'}</p>}
      </div>
      {pages > 1 && <nav className="account-health-pagination" aria-label={`${title} pagination`}>
        <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span>Page {currentPage} of {pages} · {display(filtered.length)} SKUs</span>
        <button type="button" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</button>
      </nav>}
      </>}
    </>}
  </section>;
}

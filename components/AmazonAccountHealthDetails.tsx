'use client';

import DashboardValue from './DashboardValue';

import { accountHealthOdrRange } from '../services/accountHealthDefectEstimate.mjs';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import AccountHealthStatus from './AccountHealthStatus';
import { useGlobalDateRange } from './GlobalDateRange';

type HealthValue = {
  rate?: number;
  status?: string;
  ahrScore?: number;
  ahrStatus?: string;
  targetValue?: number;
  targetCondition?: string;
  reportingDateRange?: { reportingDateFrom?: string; reportingDateTo?: string };
  orderCount?: number;
  lateShipmentCount?: number;
  cancellationCount?: number;
  shipmentCount?: number;
  validTrackingCount?: number;
  onTimeDeliveryCount?: number;
  shipmentCountWithValidTracking?: number;
  unitOnTimeDeliveryCount?: number;
  totalUnitCount?: number;
  invoiceDefect?: { count?: number };
  orderWithDefects?: { count?: number; status?: string };
  claims?: { count?: number; status?: string };
  chargebacks?: { count?: number; status?: string };
  negativeFeedback?: { count?: number; status?: string };
  defectsCount?: number;
  warningsCount?: number;
  afn?: HealthValue;
  mfn?: HealthValue;
  [key: string]: unknown;
};
type Metric = { category: string; value: HealthValue | HealthValue[] };
type Report = {
  capturedAt: string;
  marketplaceId: string;
  reportType?: string;
  reportId?: string;
  accountStatuses: { marketplaceId: string; status: string }[];
  performanceMetrics: { marketplaceId: string; metrics: Metric[] }[];
};
type ClaimEvent = { dateFiled: string | null; orderId: string | null; amount: number | null; currency: string | null };
type ClaimData = { available: boolean; events: ClaimEvent[]; chargebacks?: ClaimEvent[]; chargebackPartial?: boolean; chargebackRange?: { startDate?: string; endDate?: string }; reason?: string; truncated?: boolean; source?: string; noClaimsInWindow?: boolean; pending?: boolean; pagesLoaded?: number; capturedAt?: string; reportingRange?: { startDate: string; endDate: string } };
type DetailRow = {
  metric: string;
  subMetric: string;
  target: string;
  current: string;
  previous?: string;
  change?: string;
  status: string;
  numerator: string;
  denominator: string;
  from: string;
  to: string;
  sourceField: string;
  metricId: string;
  headroom?: string;
};
type Section = { title: string; rows: DetailRow[] };
type RowSpec = {
  metric: string;
  category: string;
  field: string;
  id: string;
  subMetric?: 'afn' | 'mfn';
  valueField?: string;
  numeratorField?: string;
  denominatorField?: string;
  rate?: boolean;
};

const ODR_COMPONENTS = [
  { name: 'A-to-z claims', valueField: 'claims', field: 'claims.count', base: 'AH-09-CLM' },
  { name: 'Chargebacks', valueField: 'chargebacks', field: 'chargebacks.count', base: 'AH-09-CB' },
  { name: 'Negative feedback', valueField: 'negativeFeedback', field: 'negativeFeedback.count', base: 'AH-09-NF' },
] as const;
const DEFECT_ORDERS_FIELD = 'orderDefectRate.orderWithDefects.count';

const POLICY_FIELDS = [
  ['Suspected intellectual property violations', 'suspectedIntellectualPropertyViolations', 'AH-07'],
  ['Received intellectual property complaints', 'receivedIntellectualPropertyComplaints', 'AH-07'],
  ['Product authenticity customer complaints', 'productAuthenticityCustomerComplaints', 'AH-07'],
  ['Product condition customer complaints', 'productConditionCustomerComplaints', 'AH-07'],
  ['Food and product safety issues', 'foodAndProductSafetyIssues', 'AH-07'],
  ['Listing policy violations', 'listingPolicyViolations', 'AH-07'],
  ['Restricted product policy violations', 'restrictedProductPolicyViolations', 'AH-07'],
  ['Customer product reviews policy violations', 'customerProductReviewsPolicyViolations', 'AH-07'],
  ['Other policy violations', 'otherPolicyViolations', 'AH-07'],
  ['Product safety customer complaints', 'productSafetyCustomerComplaints', 'AH-07'],
  ['Document requests', 'documentRequests', 'AH-07'],
] as const;

const RATE_SPECS: RowSpec[] = [
  { metric: 'Late shipment rate', category: 'lateShipmentRate', field: 'lateShipmentRate.rate', id: 'AH-16', valueField: 'rate', numeratorField: 'lateShipmentCount', denominatorField: 'orderCount', rate: true },
  { metric: 'Pre-fulfillment cancellation rate', category: 'preFulfillmentCancellationRate', field: 'preFulfillmentCancellationRate.rate', id: 'AH-17', valueField: 'rate', numeratorField: 'cancellationCount', denominatorField: 'orderCount', rate: true },
  { metric: 'Valid tracking rate', category: 'validTrackingRate', field: 'validTrackingRate.rate', id: 'AH-18', valueField: 'rate', numeratorField: 'validTrackingCount', denominatorField: 'shipmentCount', rate: true },
  { metric: 'On-time delivery rate — shipments', category: 'onTimeDeliveryRate', field: 'onTimeDeliveryRate.rate', id: 'AH-19', valueField: 'rate', numeratorField: 'onTimeDeliveryCount', denominatorField: 'shipmentCountWithValidTracking', rate: true },
  { metric: 'Unit on-time delivery rate', category: 'unitOnTimeDeliveryRate', field: 'unitOnTimeDeliveryRate.rate', id: 'AH-52', valueField: 'rate', numeratorField: 'unitOnTimeDeliveryCount', denominatorField: 'totalUnitCount', rate: true },
  { metric: 'Invoice defect rate', category: 'invoiceDefectRate', field: 'invoiceDefectRate.rate', id: 'AH-15', valueField: 'rate', numeratorField: 'invoiceDefect.count', denominatorField: 'orderCount', rate: true },
];

const display = (value: unknown) => value == null ? 'Not returned by Amazon' : String(value);
const raw = (value: unknown) => value != null && typeof value === 'object' ? value as Record<string, unknown> : {};
const pathValue = (value: unknown, path: string) => path.split('.').reduce<unknown>((current, key) => raw(current)[key], value);
const asReportMetrics = (report?: Report | null) => report?.performanceMetrics.find(entry => entry.marketplaceId === report.marketplaceId)?.metrics ?? [];
const findValue = (metrics: Metric[], category: string): HealthValue | undefined => {
  const value = metrics.find(metric => metric.category === category)?.value;
  return Array.isArray(value) ? value[0] : value;
};
const rateText = (value: unknown) => typeof value === 'number' ? `${(value * 100).toFixed(2)}%` : 'Not returned by Amazon';
const sheetDate = (value?: string) => {
  if (!value) return 'Not returned by Amazon';
  const match = value.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value;
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(match[2]) - 1];
  return `${match[3]}-${month}-${match[1].slice(-2)}`;
};
const statusLabel = (value?: string) => value || 'Not returned by Amazon';
const targetLabel = (value?: HealthValue, rate = false) => {
  if (typeof value?.targetValue !== 'number') return 'n/a';
  const condition = value.targetCondition === 'LESS_THAN' ? 'Under' : value.targetCondition === 'GREATER_THAN' ? 'Over' : value.targetCondition === 'EQUALS' ? 'Equals' : value.targetCondition || '';
  const threshold = rate ? rateText(value.targetValue) : value.targetValue;
  return `${condition} ${threshold}`;
};

function baseRow(input: {
  metric: string; field: string; id: string; subMetric?: string; value?: unknown; target?: string;
  numerator?: unknown; denominator?: unknown; rate?: boolean; status?: string; range?: HealthValue['reportingDateRange']; noReportingWindow?: boolean;
}): DetailRow {
  const { metric, field, id, subMetric = '', value, target, numerator, denominator, rate = false, status, range, noReportingWindow = false } = input;
  return {
    metric, subMetric, target: target || 'n/a', current: rate ? rateText(value) : display(value),
    status: statusLabel(status),
    numerator: numerator == null ? '' : String(numerator), denominator: denominator == null ? '' : String(denominator),
    from: noReportingWindow ? '—' : sheetDate(range?.reportingDateFrom), to: noReportingWindow ? '—' : sheetDate(range?.reportingDateTo),
    sourceField: field, metricId: id,
  };
}

function headroom(value?: HealthValue, numerator?: unknown, denominator?: unknown) {
  if (!value || typeof numerator !== 'number' || typeof denominator !== 'number' || denominator <= 0 || typeof value.targetValue !== 'number') return 'Not available';
  if (value.targetCondition === 'LESS_THAN') return String(Math.max(0, Math.ceil(value.targetValue * denominator) - 1 - numerator));
  if (value.targetCondition === 'GREATER_THAN') return String(Math.max(0, numerator - Math.floor(value.targetValue * denominator) - 1));
  return '—';
}

function previousValue(report: Report | null, row: DetailRow) {
  if (!report) return null;
  if (row.sourceField === 'accountStatuses[].status') return report.accountStatuses.find(status => status.marketplaceId === report.marketplaceId)?.status;
  const [category, ...path] = row.sourceField.split('.');
  const value = findValue(asReportMetrics(report), category);
  const resolvedPath = path.map(part => part === 'afn' ? (row.subMetric === 'FBA' ? 'afn' : 'mfn') : part === 'mfn' ? (row.subMetric === 'FBM' ? 'mfn' : 'afn') : part);
  return pathValue(value, resolvedPath.join('.'));
}

function reportingDays(range?: HealthValue['reportingDateRange']) {
  const from = Date.parse(range?.reportingDateFrom?.slice(0, 10) || '');
  const to = Date.parse(range?.reportingDateTo?.slice(0, 10) || '');
  return Number.isFinite(from) && Number.isFinite(to) && to >= from ? Math.floor((to - from) / 86400_000) + 1 : null;
}

function buildSections(report: Report, previousReport: Report | null = null): Section[] {
  const metrics = asReportMetrics(report);
  const rating = findValue(metrics, 'accountHealthRating');
  const accountStatus = report.accountStatuses.find(status => status.marketplaceId === report.marketplaceId)?.status;
  const accountRows = [
    baseRow({ metric: 'Account status', field: 'accountStatuses[].status', id: 'AH-04', value: accountStatus, target: 'n/a', status: accountStatus, noReportingWindow: true }),
    baseRow({ metric: 'Account Health Rating score', field: 'accountHealthRating.ahrScore', id: 'AH-01', value: rating?.ahrScore, status: rating?.ahrStatus, target: '0–1000 scale', range: rating?.reportingDateRange }),
    baseRow({ metric: 'Account Health Rating status', field: 'accountHealthRating.ahrStatus', id: 'AH-02', value: rating?.ahrStatus, target: 'n/a', status: rating?.ahrStatus, range: rating?.reportingDateRange }),
  ];
  const odr = findValue(metrics, 'orderDefectRate');
  const odrRows: DetailRow[] = [];
  for (const channel of ['afn', 'mfn'] as const) {
    const sub = odr?.[channel];
    const label = channel === 'afn' ? 'FBA' : 'FBM';
    const suffix = channel === 'afn' ? 'AFN' : 'MFN';
    odrRows.push(baseRow({ metric: 'Order defect rate', subMetric: label, field: `orderDefectRate.${channel}.rate`, id: `AH-08-${suffix}`, value: sub?.rate, target: targetLabel(sub, true), numerator: sub?.orderWithDefects?.count, denominator: sub?.orderCount, status: sub?.status, range: sub?.reportingDateRange, rate: true }));
  }
  for (const channel of ['afn', 'mfn'] as const) {
    const sub = odr?.[channel];
    odrRows.push(baseRow({
      metric: 'Orders with defects', subMetric: channel === 'afn' ? 'FBA' : 'FBM',
      field: `orderDefectRate.${channel}.orderWithDefects.count`, id: `AH-08-COUNT-${channel}`,
      value: sub?.orderWithDefects?.count, status: sub?.orderWithDefects?.status, range: sub?.reportingDateRange,
    }));
  }
  for (const component of ODR_COMPONENTS) {
    for (const channel of ['afn', 'mfn'] as const) {
      const sub = odr?.[channel];
      const label = channel === 'afn' ? 'FBA' : 'FBM';
      const suffix = channel === 'afn' ? 'AFN' : 'MFN';
      const componentValue = sub?.[component.valueField];
      odrRows.push(baseRow({ metric: component.name, subMetric: label, field: `orderDefectRate.${channel}.${component.field}`, id: `${component.base}-${suffix}`, value: componentValue?.count, status: componentValue?.status, range: sub?.reportingDateRange }));
    }
  }
  const shippingRows = RATE_SPECS.map(spec => {
    const value = findValue(metrics, spec.category);
    return baseRow({ metric: spec.metric, field: spec.field, id: spec.id, value: value?.[spec.valueField || 'rate'], target: targetLabel(value, spec.rate), numerator: pathValue(value, spec.numeratorField || ''), denominator: pathValue(value, spec.denominatorField || ''), status: value?.status, range: value?.reportingDateRange, rate: spec.rate });
  });
  const policyRows = POLICY_FIELDS.map(([label, category, id]) => {
    const value = findValue(metrics, category);
    return baseRow({ metric: label, field: `${category}.defectsCount`, id, value: value?.defectsCount, target: targetLabel(value), status: value?.status, range: value?.reportingDateRange });
  });
  const warnings = findValue(metrics, 'policyViolationWarnings');
  policyRows.push(baseRow({ metric: 'Policy violation warnings', field: 'policyViolationWarnings.warningsCount', id: 'AH-54', value: warnings?.warningsCount, range: warnings?.reportingDateRange }));
  const lateWindows = metrics.find(metric => metric.category === 'lateShipmentRateList')?.value;
  if (Array.isArray(lateWindows)) {
    const base = findValue(metrics, 'lateShipmentRate')?.reportingDateRange;
    for (const value of lateWindows) {
      const window = value.reportingDateRange;
      if (base?.reportingDateFrom === window?.reportingDateFrom && base?.reportingDateTo === window?.reportingDateTo) continue;
      const days = reportingDays(window);
      shippingRows.push(baseRow({ metric: days ? `Late shipment rate — ${days} days` : 'Late shipment rate — reporting window', field: 'lateShipmentRate.rate', id: 'AH-16-window', value: value.rate, target: targetLabel(value, true), numerator: value.lateShipmentCount, denominator: value.orderCount, status: value.status, range: value.reportingDateRange, rate: true }));
    }
  }
  for (const row of [...odrRows, ...shippingRows]) {
    const spec = RATE_SPECS.find(item => item.field === row.sourceField);
    const value = row.sourceField.startsWith('orderDefectRate.') ? odr?.[row.subMetric === 'FBA' ? 'afn' : 'mfn'] : row.metricId === 'AH-16-window' && Array.isArray(lateWindows) ? lateWindows.find(item => sheetDate(item.reportingDateRange?.reportingDateFrom) === row.from && sheetDate(item.reportingDateRange?.reportingDateTo) === row.to) : findValue(metrics, spec?.category || '');
    row.headroom = row.sourceField.endsWith('.rate') ? headroom(value, row.numerator === '' ? undefined : Number(row.numerator), row.denominator === '' ? undefined : Number(row.denominator)) : '—';
  }
  const result = [
    { title: '1. Account status and rating', rows: accountRows },
    { title: '2. Order defect rate (ODR)', rows: odrRows },
    { title: '3. Shipping and invoice performance', rows: shippingRows },
    { title: '4. Policy compliance (violations in the window)', rows: policyRows },
  ];
  for (const row of result.flatMap(section => section.rows)) {
    const previousLateWindows = previousReport && asReportMetrics(previousReport).find(metric => metric.category === 'lateShipmentRateList')?.value;
    const currentLateWindow = row.metricId === 'AH-16-window' && Array.isArray(lateWindows) ? lateWindows.find(item => sheetDate(item.reportingDateRange?.reportingDateFrom) === row.from && sheetDate(item.reportingDateRange?.reportingDateTo) === row.to) : null;
    const days = reportingDays(currentLateWindow?.reportingDateRange);
    const previous = row.metricId === 'AH-16-window' ? (days && Array.isArray(previousLateWindows) ? previousLateWindows.find(item => reportingDays(item.reportingDateRange) === days)?.rate : null) : previousValue(previousReport, row);
    row.previous = previous == null ? 'n/a' : row.sourceField.endsWith('.rate') ? rateText(previous) : String(previous);
    const currentNumber = Number(row.current.replace('%', ''));
    const previousNumber = Number(row.previous.replace('%', ''));
    if (row.previous === 'n/a' || !Number.isFinite(currentNumber) || !Number.isFinite(previousNumber)) {
      row.change = row.previous === 'n/a' ? 'n/a' : row.current === row.previous ? 'No change' : 'Changed';
    } else {
      const difference = currentNumber - previousNumber;
      row.change = difference === 0 ? 'No change' : `${difference > 0 ? '+' : ''}${difference.toFixed(2)}${row.current.endsWith('%') ? ' pp' : ''}`;
    }
  }
  return result;
}

function accountHealthClaims(claimData: ClaimData | null) {
  const events = claimData?.events ?? [];
  const usableAmounts = events.filter(event => typeof event.amount === 'number' && event.currency === 'USD');
  const allAmountsReturned = events.length === usableAmounts.length;
  const amountTotal = claimData?.available && allAmountsReturned ? usableAmounts.reduce((total, event) => total + (event.amount ?? 0), 0) : null;
  return {
    count: claimData?.available ? events.length : null,
    asOf: claimData?.capturedAt,
    amountTotal,
    events,
    available: Boolean(claimData?.available),
    loading: claimData === null || Boolean(claimData.pending && !claimData.available),
    reason: claimData?.reason,
    truncated: Boolean(claimData?.truncated || claimData?.pending),
    noClaimsInWindow: Boolean(claimData?.noClaimsInWindow),
    sourceField: claimData?.source || 'Finances API · FinancialEvents.GuaranteeClaimEventList',
  };
}

const columns: [keyof DetailRow, string][] = [
  ['metric', 'Metric'], ['target', 'Target'], ['current', 'Current'],
  ['previous', 'Previous'], ['change', 'Change'], ['status', 'Status'],
];

function MetricTable({ rows, hideTarget = false, claimCounts = false }: { rows: DetailRow[]; hideTarget?: boolean; claimCounts?: boolean }) {
  const claimHeadings = { metric: 'Claim Metric', current: 'Current Count', previous: 'Previous Count', change: 'Change in Count' };
  const visibleColumns = hideTarget ? columns.filter(([key]) => key !== 'target') : columns;
  return <div className="account-health-table-wrap">
    <table className="account-health-table account-health-sheet-table account-health-primary-metric-table">
      <thead><tr>{visibleColumns.map(([key, heading]) => <th key={heading} scope="col">{claimCounts && key in claimHeadings ? claimHeadings[key as keyof typeof claimHeadings] : heading}</th>)}</tr></thead>
      <tbody>
        {rows.map((row, rowIndex) => <tr data-health-field={row.sourceField} tabIndex={-1} key={rowIndex}>
          <th className="account-health-metric-name" scope="row">{claimCounts ? 'Reported Claims' : row.metric}{row.subMetric && ` (${row.subMetric})`}</th>
          {visibleColumns.slice(1).map(([key]) => {
            const value = row[key] === '' || row[key] == null ? '—' : display(row[key]);
            const isStatusValue = (key === 'current' || key === 'previous')
              && (row.sourceField === 'accountStatuses[].status' || row.sourceField === 'accountHealthRating.ahrStatus');
            const label = isStatusValue && /^[A-Z]+(?:[ _-][A-Z]+)*$/.test(value)
              ? value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ')
              : value;
            return <td key={key} className={key === 'current' ? 'dashboard-stat' : undefined}>
              {key === 'status' && row.metric === 'Chargebacks' && row.status === 'NONE' ? 'No chargebacks' : key === 'status' ? <AccountHealthStatus status={claimCounts && row.status === 'NONE' && row.current === 0 ? 'No Claims' : row.status} /> : <DashboardValue value={label} />}
            </td>;
          })}
        </tr>)}
      </tbody>
    </table>
  </div>;
}

type FeedbackData = { available: boolean; rows: { date: string | null; rating: number; comment?: string; response?: string; orderId?: string }[]; pending?: boolean; error?: string; capturedAt?: string };
type ListingIssues = { rows: { sku?: string; asin?: string; product?: string; message?: string; severity?: string; categories?: string[] }[]; partial?: boolean; available: boolean; reasonCode?: 'seller_id_missing' };
type DefectEstimate = { from?: string; to?: string; rows: { orderId: string; date: string; sources: string; asin?: string; sku?: string; product?: string; channel?: string }[]; distinctOrders: number; unmatchedOrders: number; missingSources: string[] };
type OrderDetail = { orderId?: string; orderDate?: string; sku?: string; title?: string; fulfillmentChannel?: string; status?: string; shipServiceLevel?: string; shipState?: string; latestShipDate?: string; earliestDeliveryDate?: string; latestDeliveryDate?: string };
const subscribeLocation = (callback: () => void) => { window.addEventListener('popstate', callback); return () => window.removeEventListener('popstate', callback); };
const DETAIL_PAGE_SIZES = [25, 50, 100];

function TableRows({ count, fixedPageSize, children }: { count: number; fixedPageSize?: number; children: (start: number, end: number) => ReactNode }) {
  const [selectedPageSize, setPageSize] = useState(DETAIL_PAGE_SIZES[0]);
  const pageSize = fixedPageSize ?? selectedPageSize;
  const [requestedPage, setPage] = useState(1);
  const paginated = count > (fixedPageSize ?? DETAIL_PAGE_SIZES[0]);
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.min(requestedPage, pages);
  const start = paginated ? (page - 1) * pageSize : 0;
  const end = paginated ? Math.min(start + pageSize, count) : count;
  return <div className="health-details-table-block">{children(start, end)}{paginated && <nav className="account-health-pagination" aria-label="Table pagination">
    {fixedPageSize === undefined && <label>Rows per page <select value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}>{DETAIL_PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}</select></label>}
    <div><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span aria-live="polite">Page {page} of {pages}</span><button type="button" disabled={page === pages} onClick={() => setPage(page + 1)}>Next</button></div>
  </nav>}</div>;
}
function DetailTable({ headings, rows, empty, fixedPageSize, singleLine = false, tableClassName = '' }: { headings: string[]; rows: string[][]; empty: string; fixedPageSize?: number; singleLine?: boolean; tableClassName?: string }) {
  return <TableRows count={rows.length} fixedPageSize={fixedPageSize}>{(start, end) => <div className="account-health-table-wrap"><table className={`account-health-table account-health-sheet-table ${tableClassName}`.trim()}><thead><tr>{headings.map(heading => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{rows.length ? rows.slice(start, end).map((row, index) => <tr key={start + index}>{row.map((value, column) => <td key={column}>{headings[column] === 'Status' ? <AccountHealthStatus status={value} /> : singleLine ? <span className="health-table-single-line" title={value}>{value}</span> : value}</td>)}</tr>) : <tr><td colSpan={headings.length}>{empty}</td></tr>}</tbody></table></div>}</TableRows>;
}

function PolicyListingIssues({ issues, reportedViolations, restrictedView }: { issues: ListingIssues | null; reportedViolations: string[][]; restrictedView: boolean }) {
  const rows = issues?.available ? issues.rows
    .filter(issue => !restrictedView || issue.categories?.some(category => /^RESTRICTED_PRODUCTS?(?:_POLICY(?:_VIOLATION)?)?$/.test(category))
      || /\brestricted products? policy\b/i.test(issue.message ?? ''))
    .sort((a, b) => Number(b.severity === 'ERROR') - Number(a.severity === 'ERROR'))
    .map(issue => [
      issue.product || '—',
      issue.asin || '—',
      issue.sku || '—',
      issue.severity === 'ERROR' ? 'Error' : issue.severity === 'WARNING' ? 'Warning' : issue.severity || '—',
      issue.message || 'No issue description provided.',
    ]) : [];

  return <section className="account-health-detail-section account-health-sheet-section health-policy-listings" aria-labelledby="health-policy-listings">
    <header>
      <h2 id="health-policy-listings">Current listing issues</h2>
      <a className="health-seller-central-link"
        href={restrictedView ? 'https://sellercentral.amazon.com/performance/account/health/product-policies?t=restricted' : 'https://sellercentral.amazon.com/performance/dashboard'}
        target="_blank" rel="noreferrer">Open Seller Central</a>
    </header>
    {rows.length > 0 ? <>
      {issues?.partial && <p role="status">Partial results shown.</p>}
      <DetailTable headings={['Product', 'ASIN', 'SKU', 'Severity', 'Issue']} rows={rows} empty="No listing issues reported." />
    </> : <>
      {issues?.reasonCode !== 'seller_id_missing' && <p role="status">
        {!issues ? 'Loading listing issues…' : issues.available
          ? restrictedView ? `No affected product identified in the Amazon listing results${issues.partial ? ' checked so far' : ''}.` : 'No current listing issues returned.'
          : 'Amazon listing issues are unavailable.'}
      </p>}
      {issues && reportedViolations.length > 0 &&
        <DetailTable headings={['Policy', 'Reported count']} rows={reportedViolations} empty="No reported violations." />
      }
      {issues?.reasonCode === 'seller_id_missing' && reportedViolations.length === 0 && <p role="status">Listing-level details are unavailable.</p>}
    </>}
  </section>;
}

function RatingTrend() {
  const [snapshots, setSnapshots] = useState<{ capturedAt: string; rating?: HealthValue }[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/amazon/account-health?view=trend', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw Error('Account Health history unavailable.');
        const body = await response.json();
        if (!controller.signal.aborted) setSnapshots(body.snapshots || []);
      }).catch(() => { if (!controller.signal.aborted) setSnapshots([]); });
    return () => controller.abort();
  }, []);
  const rows = (snapshots || []).filter(snapshot => snapshot.rating?.ahrScore != null).reverse()
    .map(snapshot => [sheetDate(snapshot.capturedAt), display(snapshot.rating?.ahrScore), display(snapshot.rating?.ahrStatus)]);
  return <section className="account-health-detail-section account-health-sheet-section health-rating-history" aria-labelledby="health-rating-history-title">
    <h2 id="health-rating-history-title">Account Health Rating history</h2>
    <DetailTable fixedPageSize={10} headings={['Date', 'AHR score', 'Status']} rows={rows} empty={snapshots ? 'No saved rating history available.' : 'Loading saved rating history…'} />
  </section>;
}

function MetricDetails({ report, selectedField, startDate, endDate, claimData }: { report: Report; selectedField: string; startDate: string; endDate: string; claimData: ClaimData | null }) {
  const lateShipmentView = selectedField === 'lateShipmentRate.rate';
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [eventOrderResult, setEventOrderResult] = useState<{ ids: string; rows: OrderDetail[] } | null>(null);
  const eventOrderIds = [...new Set([...(claimData?.events ?? []), ...(claimData?.chargebacks ?? [])]
    .map(event => event.orderId).filter((id): id is string => Boolean(id && /^\d{3}-\d{7}-\d{7}$/.test(id))))].sort().join(',');
  useEffect(() => {
    if (!eventOrderIds) return;
    const ids = eventOrderIds.split(',');
    const controller = new AbortController();
    const load = async () => {
      const rows: OrderDetail[] = [];
      for (let index = 0; index < ids.length; index += 100) {
        const query = new URLSearchParams();
        for (const id of ids.slice(index, index + 100)) query.append('orderId', id);
        const response = await fetch(`/api/amazon/account-health/orders?${query}`, {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        });
        if (!response.ok) throw Error('Related order lookup failed.');
        const body = await response.json();
        rows.push(...body.orderRecords);
      }
      if (!controller.signal.aborted) setEventOrderResult({ ids: eventOrderIds, rows });
    };
    void load().catch(() => {
      if (!controller.signal.aborted) setEventOrderResult({ ids: eventOrderIds, rows: [] });
    });
    return () => controller.abort();
  }, [eventOrderIds]);
  const wantsPolicy = !selectedField || selectedField === 'totalPolicyViolations' || POLICY_FIELDS.some(([, category]) => selectedField.startsWith(category));
  const [issues, setIssues] = useState<ListingIssues | null>(null);
  useEffect(() => {
    if (!wantsPolicy) return;
    const controller = new AbortController();
    fetch('/api/amazon/account-health/listing-issues', { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]) })
      .then(response => response.json()).then(body => { if (!controller.signal.aborted) setIssues(body); })
      .catch(() => { if (!controller.signal.aborted) setIssues({ available: false, rows: [] }); });
    return () => controller.abort();
  }, [wantsPolicy]);
  const { startDate: estimateStart, endDate: estimateEnd } = accountHealthOdrRange(report);
  const wantsEstimate = !selectedField || selectedField === 'orderDefectRate.rate' || selectedField === DEFECT_ORDERS_FIELD;
  const [estimate, setEstimate] = useState<DefectEstimate | null>(null);
  const [estimateError, setEstimateError] = useState('');
  useEffect(() => {
    if (!wantsEstimate) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ view: 'defect-estimate', startDate: estimateStart, endDate: estimateEnd });
    fetch('/api/amazon/account-health/orders?' + params, { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) })
      .then(async response => {
        if (!response.ok) throw Error('Failed to load order estimate');
        const result = await response.json() as DefectEstimate;
        if (!controller.signal.aborted) {
          setEstimate(result);
          setEstimateError('');
        }
      })
      .catch(() => { if (!controller.signal.aborted) setEstimateError('The order estimate is unavailable.'); });
    return () => controller.abort();
  }, [wantsEstimate, estimateStart, estimateEnd, claimData?.pending, claimData?.capturedAt]);
  const wantsOpenOrders = !selectedField || selectedField.startsWith('lateShipmentRate') || /onTimeDeliveryRate/i.test(selectedField);
  const [openOrders, setOpenOrders] = useState<{ orders?: OrderDetail[]; since?: string; partial?: boolean; error?: string } | null>(null);
  useEffect(() => {
    if (!wantsOpenOrders) return;
    const controller = new AbortController();
    fetch('/api/amazon/account-health/orders?view=open-fbm', { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]) })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw Error(body.error);
        if (!controller.signal.aborted) setOpenOrders(body);
      })
      .catch(error => { if (!controller.signal.aborted) setOpenOrders({ error: error.message || 'Open FBM orders are unavailable.' }); });
    return () => controller.abort();
  }, [wantsOpenOrders]);
  const wantsFeedback = !selectedField || selectedField === 'orderDefectRate.rate' || selectedField.startsWith('orderDefectRate.negativeFeedback');
  const [feedback, setFeedback] = useState<FeedbackData | null>(null);
  useEffect(() => {
    if (!wantsFeedback) return;
    const controller = new AbortController();
    const pollUntil = Date.now() + 45_000;
    let timer: ReturnType<typeof setTimeout>;
    const load = () => fetch('/api/amazon/account-health/feedback', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]), cache: 'no-store' })
      .then(response => response.json()).then(body => {
        if (controller.signal.aborted) return;
        setFeedback(body);
        if (body.pending && Date.now() + 5000 < pollUntil) timer = setTimeout(load, 5000);
      }).catch(() => {
        if (!controller.signal.aborted) setFeedback(current => current?.available ? current : { available: false, rows: [], error: 'Feedback could not be loaded.' });
      });
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [wantsFeedback]);
  const [orderNote, setOrderNote] = useState('Loading orders…');
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [orderReload, setOrderReload] = useState(0);
  useEffect(() => {
    const shippingMetric = /^(lateShipmentRate|preFulfillmentCancellationRate|validTrackingRate|onTimeDeliveryRate|unitOnTimeDeliveryRate)/.test(selectedField);
    const relatedOrders = /^orderDefectRate\.(claims|chargebacks)\./.test(selectedField);
    if (selectedField && !shippingMetric && !relatedOrders && !wantsFeedback) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const channel = shippingMetric ? 'fbm' : '';
    fetch(`/api/amazon/account-health/orders?${new URLSearchParams({ startDate, endDate, channel })}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]), cache: 'no-store' }).then(async response => {
      const body = await response.json();
      if (!response.ok) throw Error(body.error || 'Related orders could not be loaded.');
      setOrders(body.orderRecords || []);
      setOrderNote(body.available ? '' : 'No order data available.');
      if (body.pullFailed) setOrderNote('Latest order sync failed.');
      if (body.running) timer = setTimeout(() => setOrderReload(value => value + 1), 8000);
    }).catch(error => { if (!controller.signal.aborted) { setOrderNote(error.name === 'TimeoutError' ? 'Orders timed out. Refresh to retry.' : 'Orders could not be loaded.'); } }).finally(() => { if (!controller.signal.aborted) setOrdersLoaded(true); });
    return () => { controller.abort(); clearTimeout(timer); };
  }, [startDate, endDate, orderReload, selectedField, wantsFeedback, lateShipmentView]);
  const metrics = asReportMetrics(report);
  const odr = findValue(metrics, 'orderDefectRate');
  const reportedViolations = wantsPolicy ? POLICY_FIELDS.flatMap(([label, category]) => {
    if (selectedField && selectedField !== 'totalPolicyViolations' && !selectedField.startsWith(category + '.')) return [];
    const count = findValue(metrics, category)?.defectsCount;
    return typeof count === 'number' && (count > 0 || selectedField === `${category}.defectsCount`) ? [[label, count.toLocaleString()]] : [];
  }) : [];
  const odrView = selectedField === 'orderDefectRate.rate';
  const show = (field: string) => !selectedField || selectedField.startsWith(field) || odrView && field.startsWith('orderDefectRate.');
  const fbm = orders.filter(order => /^(merchant|mfn|fbm)$/i.test(order.fulfillmentChannel || ''));
  const section = (title: string, content: ReactNode, action?: ReactNode) => odrView
    ? <details className="health-details-disclosure">
      <summary>{title}<ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="health-details-disclosure-body">{action && <div className="health-details-section-heading">{action}</div>}{content}</div>
    </details>
    : <section className="account-health-detail-section account-health-sheet-section">{action ? <div className="health-details-section-heading"><h2>{title}</h2>{action}</div> : <h2>{title}</h2>}{content}</section>;
  const orderRows = (rows: OrderDetail[]) => rows.map(order => [order.orderId || 'Not returned', order.sku || 'Not returned', order.title || 'Not returned', lateShipmentView ? sheetDate(order.orderDate) : order.orderDate || 'Not returned', order.status || 'Not returned', order.shipServiceLevel || 'Not returned', order.shipState || 'Not returned']);
  const orderTable = (rows: OrderDetail[]) => <DetailTable headings={['Order ID', 'SKU', 'Product', 'Order date', 'Status', 'Ship service level', 'Ship-to state']} rows={orderRows(rows)} fixedPageSize={lateShipmentView ? 10 : undefined} singleLine={lateShipmentView} tableClassName="health-order-details-table" empty={ordersLoaded ? 'No matching FBM orders in the selected dates.' : 'Loading orders…'} />;
  const eventOrders = eventOrderResult?.ids === eventOrderIds ? eventOrderResult.rows : [];
  const matchedEventIds = new Set(eventOrders.map(order => order.orderId));
  const ordersById = new Map<string, OrderDetail[]>();
  for (const order of [...orders.filter(order => !matchedEventIds.has(order.orderId)), ...eventOrders]) {
    if (!order.orderId) continue;
    const related = ordersById.get(order.orderId) || [];
    related.push(order);
    ordersById.set(order.orderId, related);
  }
  const eventsTable = (events: ClaimEvent[], empty: string) => {
    const rows = events.flatMap(event => {
      const values = [event.orderId || 'Not returned', display(event.amount), event.currency || 'Not returned', sheetDate(event.dateFiled || undefined)];
      const related = event.orderId ? ordersById.get(event.orderId) : undefined;
      return related?.length ? related.map(order => [...values, order.sku || '—', order.title || '—', order.fulfillmentChannel || '—']) : [[...values, '—', '—', '—']];
    });
    return <DetailTable headings={['Order ID', 'Amount', 'Currency', 'Date posted', 'SKU', 'Product', 'Channel']} rows={rows} empty={empty} />;
  };
  const withinMetricWindow = (category: string) => {
    const range = findValue(metrics, category)?.reportingDateRange;
    const from = range?.reportingDateFrom?.slice(0, 10);
    const to = range?.reportingDateTo?.slice(0, 10);
    return fbm.filter(order => order.orderDate && (!from || order.orderDate >= from) && (!to || order.orderDate <= to));
  };
  const shipmentOrders = withinMetricWindow('lateShipmentRate');
  const shipmentBreakdown = () => (['shipServiceLevel', 'shipState'] as const).map(field => {
    const byValue = new Map<string, Set<string>>();
    for (const order of shipmentOrders) {
      if (!order.orderId) continue;
      const label = order[field] || 'Not returned';
      if (!byValue.has(label)) byValue.set(label, new Set());
      byValue.get(label)?.add(order.orderId);
    }
    const rows = [...byValue].sort((a, b) => b[1].size - a[1].size).map(([label, ids]) => [label, ids.size.toLocaleString()]);
    if (lateShipmentView && field === 'shipServiceLevel') {
      return rows.length > 0 ? <dl key={field} className="health-shipment-service-cards" aria-label="Distinct orders by service level">
        {rows.map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
      </dl> : null;
    }
    return <DetailTable key={field} headings={[field === 'shipState' ? 'Ship-to state' : 'Service level', 'Distinct orders']} rows={rows} empty="No orders to summarize." />;
  });
  const trackingOrders = withinMetricWindow('validTrackingRate');
  const cancellations = withinMetricWindow('preFulfillmentCancellationRate').filter(order => /cancel/i.test(order.status || ''));
  const groups = (key: 'sku' | 'orderDate') => {
    const result = new Map<string, Set<string>>();
    for (const order of cancellations) { const label = order[key] || 'Not returned'; const group = result.get(label) || new Set<string>(); if (order.orderId) group.add(order.orderId); result.set(label, group); }
    return Array.from(result, ([label, ids]) => [label, String(ids.size)]);
  };
  return <>
    {!odrView && show('orderDefectRate.rate') && section('Defect type split — reported component counts', <>
      <DetailTable headings={['Defect type', 'FBA', 'FBM']} rows={ODR_COMPONENTS.map(component => [component.name, display(odr?.afn?.[component.valueField]?.count), display(odr?.mfn?.[component.valueField]?.count)])} empty="No component data returned." />
      {ODR_COMPONENTS.map(component => { const a = odr?.afn?.[component.valueField]?.count; const b = odr?.mfn?.[component.valueField]?.count; const count = typeof a === 'number' && typeof b === 'number' ? a + b : null; return <p key={component.name}>{component.name}: {count ?? 'Not returned'} {count != null && <meter min={0} max={Math.max(1, ...ODR_COMPONENTS.map(item => (odr?.afn?.[item.valueField]?.count || 0) + (odr?.mfn?.[item.valueField]?.count || 0)))} value={count} aria-label={component.name} />}</p>; })}
      <p>Component counts may overlap. Amazon does not return a confirmed defective-order list. An estimated list needs claims, chargeback and feedback sources; missing sources cannot be treated as zero defects.</p>
    </>)}
    {wantsEstimate && section('Orders with Defect Evidence', <>
      <DetailTable headings={['Order ID', 'Purchase date', 'Evidence', 'ASIN', 'SKU', 'Product', 'Channel']} rows={(estimate?.rows || []).map(row => [row.orderId, row.date, row.sources, row.asin || 'Not returned', row.sku || 'Not returned', row.product || 'Not returned', row.channel || 'Not returned'])} empty={estimate ? 'No matching evidence in the selected dates.' : estimateError || 'Loading the order estimate…'} />
    </>)}
    {odrView && section('Reported defect counts', <>
      <p>Defect counts can overlap across types.</p>
      <DetailTable headings={['Defect type', 'FBA', 'FBM', 'Total']} rows={ODR_COMPONENTS.map(component => {
        const fba = odr?.afn?.[component.valueField]?.count;
        const fbm = odr?.mfn?.[component.valueField]?.count;
        return [component.name, display(fba), display(fbm), display(typeof fba === 'number' && typeof fbm === 'number' ? fba + fbm : undefined)];
      })} empty="No component data returned." />
    </>)}
    {show('orderDefectRate.claims') && section('Orders and Products Linked to Claims', <><DetailTable headings={['Amazon Order ID', 'SKU', 'Product Name', 'Fulfillment Channel']} rows={(claimData?.events || []).flatMap(event => { const related = orders.filter(order => order.orderId === event.orderId); return related.length ? related.map(order => [event.orderId || 'Not returned', order.sku || 'Not returned', order.title || 'Not returned', order.fulfillmentChannel || 'Not returned']) : [[event.orderId || 'Not returned', 'No matching order in saved data', 'Not available', 'Not available']]; })} empty={claimData?.available && claimData.pending ? "No claim events found so far." : !claimData || claimData.pending ? "Waiting for the first Amazon results…" : claimData.reason || "No returned claim events to match to orders."} /></>, <a className="health-seller-central-link" href="https://sellercentral.amazon.com/performance/dashboard" target="_blank" rel="noreferrer">View Claims in Seller Central</a>)}
    {show('orderDefectRate.chargebacks') && section('Chargeback events', <>
      {(claimData?.truncated || claimData?.pending) && <p>Pull in progress or incomplete</p>}
      {claimData?.chargebackPartial && claimData.chargebackRange && <p>Saved finance coverage {sheetDate(claimData.chargebackRange.startDate)} to {sheetDate(claimData.chargebackRange.endDate)}</p>}
      {eventsTable(claimData?.chargebacks ?? [], !claimData || claimData.pending ? 'Loading Amazon financial events…' : !claimData.chargebacks ? 'Chargeback events are unavailable from Amazon.' : claimData.truncated ? 'No chargebacks in the pages checked so far.' : 'No chargeback financial events returned for this date range.')}
    </>, <a className="health-seller-central-link" href="https://sellercentral.amazon.com/performance/dashboard" target="_blank" rel="noreferrer">Open Seller Central</a>)}
    {show('orderDefectRate.negativeFeedback') && section('Negative and neutral feedback', <>{feedback?.pending && feedback.available && <p role="status">Showing saved feedback while Amazon prepares an update.</p>}
      <DetailTable headings={['Date', 'Rating', 'Comment', 'Order ID', 'SKU', 'Product']} rows={(feedback?.rows || []).filter(row => !row.date || ((!startDate || row.date >= startDate) && (!endDate || row.date <= endDate))).flatMap(row => {
        const values = [sheetDate(row.date || undefined), String(row.rating), row.comment || 'Not returned', row.orderId || 'Not returned'];
        const related = row.orderId ? ordersById.get(row.orderId) : undefined;
        return related?.length ? related.map(order => [...values, order.sku || 'Not available', order.title || 'Not available']) : [[...values, 'Not available', 'Not available']];
      })} empty={!feedback ? 'Loading saved feedback…' : feedback.available ? 'No feedback in the selected dates.' : feedback.error || (feedback.pending ? 'Amazon is preparing the feedback report. Check back later.' : 'No saved feedback report.')} /></>, <a className="health-seller-central-link" href="https://sellercentral.amazon.com/performance/dashboard" target="_blank" rel="noreferrer">Open Seller Central</a>)}
    {show('lateShipmentRate') && section(lateShipmentView ? 'Merchant-fulfilled orders' : 'FBM shipment context', <>
      {lateShipmentView ? <div className="health-shipment-orders">{orderTable(shipmentOrders)}</div> : orderTable(shipmentOrders)}
      {lateShipmentView ? <details className="health-details-disclosure health-shipment-breakdown">
        <summary>Orders by service level and state<ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="health-details-disclosure-body">{shipmentBreakdown()}</div>
      </details> : shipmentBreakdown()}
    </>)}
    {wantsOpenOrders && section(lateShipmentView ? 'Open orders and shipping deadlines' : 'Open FBM orders and Amazon deadlines', <>
      <DetailTable headings={['Order ID', 'Order date', 'Status', 'Ship by (UTC)', 'Earliest promised delivery (UTC)', 'Latest promised delivery (UTC)']}
        rows={(openOrders?.orders || []).map(order => [order.orderId || 'Not returned', sheetDate(order.orderDate), order.status || 'Not returned', order.latestShipDate || 'Not returned', order.earliestDeliveryDate || 'Not returned', order.latestDeliveryDate || 'Not returned'])}
        empty={openOrders?.error || (openOrders ? 'No open FBM orders returned for this lookback.' : 'Loading open FBM orders from Amazon…')} />
    </>)}
    {show('preFulfillmentCancellationRate') && section('Cancelled FBM orders — includes buyer cancellations', <>{orderTable(cancellations)}<div className="health-cancellation-breakdowns"><DetailTable headings={['SKU', 'Distinct cancelled orders']} rows={groups('sku')} empty="No cancelled FBM orders available." /><DetailTable headings={['Day', 'Distinct cancelled orders']} rows={groups('orderDate')} empty="No cancelled FBM orders available." /></div><p>Who cancelled and why are not returned. These rows may differ from Amazon’s pre-fulfillment cancellation count.</p></>)}
    {show('validTrackingRate') && section('FBM Order Status Summary', <>
      {trackingOrders.length > 0 && <dl className="health-shipment-service-cards" aria-label="Distinct orders by status">
        {Array.from(new Set(trackingOrders.map(order => order.status || 'Unknown status'))).map(status => {
          const count = new Set(trackingOrders.filter(order => (order.status || 'Unknown status') === status).map(order => order.orderId).filter(Boolean)).size;
          return <div key={status}><dt>{status}</dt><dd>{count.toLocaleString()}</dd></div>;
        })}
      </dl>}
      {trackingOrders.length === 0 && <p className="account-health-note">{orderNote}</p>}
      {orderTable(trackingOrders)}
      <p>Invalid-tracking shipment IDs, tracking numbers and carriers are not returned by this source.</p>
    </>)}
    {(show('onTimeDeliveryRate') || show('unitOnTimeDeliveryRate')) && section('Order Delivery Details', <>{orderTable(withinMetricWindow(/unitOnTimeDeliveryRate/i.test(selectedField) ? 'unitOnTimeDeliveryRate' : 'onTimeDeliveryRate').filter(order => /delivered|out for delivery|return/i.test(order.status || '')))}<p>Promised delivery dates are promises, not actual delivery dates. This is not a confirmed list of late deliveries.</p></>)}
    {wantsPolicy && <PolicyListingIssues issues={issues} reportedViolations={reportedViolations} restrictedView={selectedField === 'restrictedProductPolicyViolations.defectsCount'} />}
    {show('policyViolationWarnings') && section('Warning details', <DetailTable headings={['Warning', 'Date', 'Status', 'Reporting window']} rows={[]} empty="Warning details are not returned by Amazon for this account. An empty detail list does not establish that all warnings have been resolved." />)}
    {show('invoiceDefectRate') && section('Invoice defects', <DetailTable headings={['Missing invoices', 'Late invoices', 'Invoice-eligible orders']} rows={[[display(pathValue(findValue(metrics, 'invoiceDefectRate'), 'missingInvoice.count')), display(pathValue(findValue(metrics, 'invoiceDefectRate'), 'lateInvoice.count')), display(findValue(metrics, 'invoiceDefectRate')?.orderCount)]]} empty="Not returned by Amazon" />)}
  </>;
}

export default function AmazonAccountHealthDetails() {
  const { startDate, endDate, availableRange: dashboardRange } = useGlobalDateRange();
  const [report, setReport] = useState<Report | null>(null);
  const [previousReport, setPreviousReport] = useState<Report | null>(null);
  const [availableRange, setAvailableRange] = useState({ startDate: '', endDate: '' });
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const pageScroller = document.querySelector<HTMLElement>('.persistent-dashboard-shell > main > .page-wrap');
    pageScroller?.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  const [claimResult, setClaimResult] = useState<{ query: string; data: ClaimData } | null>(null);
  const claimsStart = startDate || dashboardRange.startDate;
  const claimsEnd = endDate || dashboardRange.endDate;
  const claimsQuery = new URLSearchParams({ startDate: claimsStart, endDate: claimsEnd }).toString();
  const claimData = claimResult?.query === claimsQuery ? claimResult.data : null;
  const locationSearch = useSyncExternalStore(subscribeLocation, () => window.location.search, () => '');
  const selectedField = new URLSearchParams(locationSearch).get('field') || '';
  const claimsView = !selectedField || /^orderDefectRate\.(?:(?:afn|mfn)\.)?claims\.count$/.test(selectedField);
  const needsClaims = !selectedField || selectedField === DEFECT_ORDERS_FIELD || selectedField === 'orderDefectRate.rate'
    || /^orderDefectRate\.(?:(?:afn|mfn)\.)?(claims|chargebacks)\./.test(selectedField);
  const reportStart = startDate || (needsClaims ? claimsStart : '');
  const reportEnd = endDate || (needsClaims ? claimsEnd : '');
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ startDate: reportStart, endDate: reportEnd });
    fetch(`/api/amazon/account-health?${query}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw Error(body.error || 'Account Health data request failed.');
        if (active) {
          setReport(body.data as Report | null);
          setPreviousReport(body.previousData as Report | null);
          setError('');
          if (body.availableRange) setAvailableRange(body.availableRange);
        }
      })
      .catch(caught => { if (active) setError(caught instanceof Error ? caught.message : 'Account Health unavailable.'); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [reportStart, reportEnd]);

  useEffect(() => {
    if (!needsClaims || !claimsStart || !claimsEnd) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const loadClaims = () => fetch(`/api/amazon/account-health/claims?${claimsQuery}`, { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) return { available: false, events: [], reason: body.reason || 'Amazon claim events could not be loaded.' } as ClaimData;
        return body as ClaimData;
      })
      .then(claims => {
        if (controller.signal.aborted) return;
        setClaimResult({ query: claimsQuery, data: claims });
        if (claims.pending) timer = setTimeout(loadClaims, 5000);
      })
      .catch(() => { if (!controller.signal.aborted) setClaimResult({ query: claimsQuery, data: { available: false, events: [], reason: 'Amazon claim financial events could not be loaded. Refresh to try again.' } }); });
    void loadClaims();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [claimsStart, claimsEnd, claimsQuery, needsClaims]);

  const allSections = report ? buildSections(report, previousReport) : [];
  const ratingView = selectedField.startsWith('accountHealthRating.');
  const odrView = selectedField === 'orderDefectRate.rate';
  const isSelected = (field: string) => !selectedField || field === selectedField
    || (ratingView && (field.startsWith('accountHealthRating.') || field.startsWith('accountStatuses')))
    || (selectedField === 'totalPolicyViolations' && POLICY_FIELDS.some(([, category]) => field.startsWith(category + '.')))
    || field.replace(/\.(afn|mfn)\./, '.') === selectedField || (odrView && field.startsWith('orderDefectRate.'));
  const sections = allSections.map(section => ({ ...section, rows: section.rows.filter(row => isSelected(row.sourceField)) })).filter(section => section.rows.length);
  const effectiveStartDate = needsClaims ? claimsStart : startDate || availableRange.startDate;
  const effectiveEndDate = needsClaims ? claimsEnd : endDate || availableRange.endDate;
  const claimsPeriod = effectiveStartDate && effectiveEndDate ? `${sheetDate(effectiveStartDate)} – ${sheetDate(effectiveEndDate)}` : 'Date range unavailable';
  const inEventRange = (event: ClaimEvent) => {
    const date = event.dateFiled?.slice(0, 10);
    return (!effectiveStartDate && !effectiveEndDate) || Boolean(date && (!effectiveStartDate || date >= effectiveStartDate) && (!effectiveEndDate || date <= effectiveEndDate));
  };
  const filteredClaims = claimData ? { ...claimData, events: claimData.events.filter(inEventRange), chargebacks: claimData.chargebacks?.filter(inEventRange) } : null;
  const claims = accountHealthClaims(filteredClaims);
  const firstRow = sections[0]?.rows[0];
  const odrChannel = /^orderDefectRate\.(afn|mfn)\.rate$/.exec(selectedField)?.[1];
  const claimCountsView = Boolean(selectedField) && claimsView;
  const pageTitle = claimCountsView ? 'A-to-z Guarantee Claims' : odrChannel ? `Order defect rate — ${odrChannel === 'afn' ? 'FBA' : 'FBM'}`
    : ratingView ? 'Account Health Rating' : selectedField === 'totalPolicyViolations' ? 'Policy Violations'
      : selectedField ? firstRow?.metric || 'Account Health Details' : 'Account Health Overview';

  const invoiceView = selectedField === 'invoiceDefectRate.rate';
  const metricSections = sections.map(section =>
      <section className="account-health-detail-section account-health-sheet-section" key={section.title}>
        <h2>{claimCountsView ? 'Reported Claim Counts' : odrView ? 'Metrics by fulfillment channel' : invoiceView || selectedField === 'lateShipmentRate.rate' ? 'Rate and target' : section.title.replace(/^\d+\.\s*/, '')}</h2>
        <TableRows key={`${section.title}:${startDate}:${endDate}:${selectedField}`} count={section.rows.length}>
          {(start, end) => <MetricTable claimCounts={claimCountsView} rows={section.rows.slice(start, end)} hideTarget={section.rows.every(row => row.metric === 'Chargebacks' && row.target === 'n/a')} />}
        </TableRows>
      </section>);

  const metricDetails = report && !ratingView && <MetricDetails key={`${selectedField}:${effectiveStartDate}:${effectiveEndDate}`} report={report} selectedField={selectedField} startDate={effectiveStartDate} endDate={effectiveEndDate} claimData={filteredClaims} />;

  return <main className={`account-health-details account-health-sheet-view health-details-redesign${ratingView ? ' health-details-rating' : ''}${odrView ? ' health-details-odr' : ''}${odrChannel ? ' health-details-odr-channel' : ''}${selectedField === 'totalPolicyViolations' ? ' health-details-policy' : ''}${selectedField === 'lateShipmentRate.rate' ? ' health-details-late-shipment' : ''}${selectedField === 'validTrackingRate.rate' ? ' health-details-valid-tracking' : ''}`}>
    <div className="account-health-details-toolbar">
      <Link className="account-health-back" href="/?page=accountHealth">← Back to Account Health</Link>
    </div>
    <header className="health-details-heading"><h1>{pageTitle}</h1></header>
    {error && <p role="alert" className="account-health-detail-error">{error}</p>}
    {!loaded && !error && <p>Loading Account Health details…</p>}
    {loaded && !report && !error && <p>{startDate || endDate ? 'No saved Account Health snapshot is available in the selected date range. Choose another range or clear the filter.' : 'No saved Amazon Account Health report is available yet. Pull the latest report from the Account Health page.'}</p>}
    {report && <>
      {ratingView ? <div className="health-rating-tables">
        <RatingTrend />
        {metricSections}
      </div> : invoiceView ? <div className="health-invoice-tables">
        {metricSections}
        {metricDetails}
      </div> : metricSections}
      {odrView ? <section className="health-odr-records" aria-labelledby="health-odr-records">
        <h2 id="health-odr-records">Supporting records</h2>
        {metricDetails}
      </section> : !invoiceView && metricDetails}
    </>}
      {claimsView && <section className="account-health-detail-section account-health-sheet-section account-health-claims-sheet">
        <h2>Claim Financial Events</h2>
        {(!claimsStart || !claimsEnd) && <p className="account-health-note">Select a dashboard date range to check claim financial events.</p>}
        <div className="account-health-claims-summary">
          <div><b>Financial Events Last Checked</b><strong>{claims.asOf ? sheetDate(claims.asOf) : 'Awaiting Amazon'}</strong></div>
          <div><b>Claim Events Shown{claims.truncated ? " (partial)" : ""}</b><strong>{claims.loading ? 'Loading…' : claims.count ?? 'Not available'}</strong><small>{claims.available ? claims.sourceField : claims.loading ? 'Amazon claim events are loading; pull is incomplete' : 'No complete claim-event result available'}</small></div>
          <div><b>Total Claim Adjustments (USD){claims.truncated ? " (partial)" : ""}</b><strong>{claims.loading ? 'Loading…' : claims.amountTotal == null ? 'Not available' : claims.amountTotal.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</strong><small>{claims.available ? 'Calculated from Amazon claim-event charge adjustments' : claims.loading ? 'Waiting for Amazon Financial Events' : 'No Amazon financial-event result available'}</small></div>
        </div>
        <TableRows key={`${effectiveStartDate}:${effectiveEndDate}`} count={claims.available ? claims.events.length : 0}>{(start, end) => <div className="account-health-table-wrap"><table className="account-health-table account-health-sheet-table account-health-claims-table"><thead><tr><th>Event Posted Date</th><th>Amazon Order ID</th><th>Claim Adjustment (USD)</th></tr></thead><tbody>{claims.available && claims.events.length ? claims.events.slice(start, end).map((event, index) => <tr key={`${event.orderId}-${event.dateFiled}-${index}`}><td>{event.dateFiled ? sheetDate(event.dateFiled) : 'Not returned by Amazon'}</td><td>{event.orderId || 'Not returned by Amazon'}</td><td>{event.amount != null && event.currency === 'USD' ? event.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'Not returned'}</td></tr>) : <tr><td colSpan={3}>{claims.loading ? 'Loading A-to-z claim events from Amazon Finances API…' : claims.noClaimsInWindow ? 'Amazon Account Health reports 0 A-to-z claims in this reporting window, so there are no claim rows to list.' : claimData?.pending ? 'No A-to-z claim events found in the pages checked so far.' : claims.truncated ? claims.reason || 'The selected range was only partially covered.' : claims.available ? `No A-to-z claim financial events found for ${claimsPeriod}.` : claims.reason || 'Amazon Finance API claim events are unavailable. No complete claim-event result is available.'}</td></tr>}</tbody><tfoot><tr><td colSpan={2}>Total Claim Adjustments (USD){claims.truncated ? " (partial)" : ""}</td><td>{claims.loading ? "Loading…" : claims.amountTotal == null ? "Not available" : claims.amountTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr></tfoot></table></div>}</TableRows>
        {claimData?.truncated && !claimData.pending && <p className="account-health-claims-source">{claimData.reason || (claimData.pending ? "Results are still being retrieved." : "The selected range was only partially covered.")}</p>}
      </section>}
  </main>;
}

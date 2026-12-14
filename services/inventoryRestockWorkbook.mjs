import * as XLSX from 'xlsx';
import { defaultRestockTriggerRate, restockRecommendation, restockTargetRate } from './inventoryRestock.mjs';

export function inventoryRestockWorkbook(snapshot, month, triggerRate = defaultRestockTriggerRate) {
  const book = XLSX.utils.book_new();
  function sheet(name, headers, rows, widths = []) {
    const table = XLSX.utils.aoa_to_sheet(headers ? [headers, ...rows] : rows);
    const range = XLSX.utils.decode_range(table['!ref']);
    table['!cols'] = Array.from({ length: range.e.c + 1 }, (_, index) => ({ wch: widths[index] ?? 19 }));
    if (headers) table['!autofilter'] = { ref: table['!ref'] };
    XLSX.utils.book_append_sheet(book, table, name);
    return table;
  }
  const { rows, demand } = snapshot;
  const source = row => [row.title || row.sku, row.sku, row.asin, row.available, row.inbound, row.reserved,
    row.t7, row.t30, row.t60, row.t90, row.periodUnits, row.fulfillment, row.listingStatus];
  const sourceHeaders = ['Product', 'SKU', 'ASIN', 'Available', 'Inbound', 'Reserved', '7 Days Shipped',
    '30 Days Shipped', '60 Days Shipped', '90 Days Shipped', 'Same Month LY Units', 'Fulfillment', 'Listing Status'];
  const plans = rows.map(row => restockRecommendation(row.available, row.periodUnits, triggerRate));
  const sum = field => rows.some(row => row[field] != null) ? rows.reduce((total, row) => total + (row[field] ?? 0), 0) : null;
  const planned = plans.some(plan => plan.needed != null);
  const out = rows.some(row => row.available != null) ? rows.filter(row => row.available === 0).length : null;
  const needed = planned ? plans.filter(plan => plan.orderQuantity > 0).length : null;
  const actions = rows.map((row, index) => ({ row, plan: plans[index] }))
    .filter(({ plan }) => plan.orderQuantity > 0).sort((a, b) => (b.plan.orderQuantity ?? 0) - (a.plan.orderQuantity ?? 0));
  const formula = (f, value) => typeof value === 'number' ? { t: 'n', f, v: value } : { t: 's', f, v: value ?? '' };
  const end = Math.max(rows.length + 1, 2);
  const dashboard = sheet('Dashboard', null, [
    ['Inventory & Restocking Dashboard'],
    ['Planning month', month, 'Stock snapshot', snapshot.inventoryUpdatedAt || snapshot.catalogUpdatedAt],
    [],
    ['Total SKUs', 'Inventory Units', 'Products Needing Restocking', 'Out of Stock', 'Reserved Units'],
    [rows.length, sum('available'), formula(`IF(COUNTIF('Restock Detail'!O2:O${end},"Unavailable")=COUNTA('Source Data'!B2:B${end}),"",COUNTIF('Restock Detail'!O2:O${end},"Restock needed"))`, needed), out, sum('reserved')],
    [],
    ['Rolling Shipment Demand', 'Units Shipped', 'Returns', 'Cancelled Orders'],
    ...(demand?.windows ?? [7, 60, 90].map(days => ({ days, shipped: null, cancelled: null })))
      .map(window => [`Last ${window.days} days`, window.shipped, 'Unavailable', window.cancelled]),
    [],
    ['Top Moving Products', 'SKU', '90 Days Shipped'],
    ...(demand?.top ?? []).map(row => [row.title || row.sku, row.sku, row.t90]),
    [],
    ['Slow / Non-Moving Products', 'SKU', '30 Days Shipped', 'Status'],
    ...(demand?.slow ?? []).map(row => [row.title || row.sku, row.sku, row.t30, row.t30 ? 'Slow moving' : 'No recent shipments']),
    [],
    ['Top Restocking Analysis', 'SKU', 'Available', 'Reorder Trigger / MOQ', 'Final Order Qty'],
    ...actions.slice(0, 10).map(({ row, plan }) => [row.title || row.sku, row.sku, row.available, plan.trigger, plan.orderQuantity]),
  ], [62, 22, 30, 36, 20]);
  dashboard['!merges'] = [XLSX.utils.decode_range('A1:E1')];

  const movers = rows.filter(row => row.t90 > 0).sort((a, b) => b.t90 - a.t90);
  sheet('Top Moving Products', ['Product', 'SKU', 'ASIN', '90 Days Shipped', 'Rank'],
    movers.map((row, index) => [row.title || row.sku, row.sku, row.asin, row.t90, index + 1]), [62]);
  const restockHeaders = [...sourceHeaders.slice(0, 11), 'Target Stock', 'Reorder Trigger / MOQ', 'Final Order Quantity', 'Status'];
  const detail = rows.map((row, index) => {
    const n = index + 2;
    const { quantity, trigger, orderQuantity, needed } = plans[index];
    return [...source(row).slice(0, 11),
      formula(`IF(ISNUMBER(K${n}),ROUND(K${n}*${restockTargetRate}%,0),"")`, quantity),
      formula(`IF(ISNUMBER(K${n}),ROUND(K${n}*Controls!$B$4,0),"")`, trigger),
      formula(`IF(AND(ISNUMBER(D${n}),ISNUMBER(M${n})),IF(D${n}<=M${n},MAX(0,L${n}-M${n}),0),"")`, orderQuantity),
      formula(`IF(ISNUMBER(N${n}),IF(D${n}>M${n},"Above trigger",IF(N${n}>0,"Restock needed","Trigger met, zero to order")),"Unavailable")`, needed == null ? 'Unavailable' : !needed ? 'Above trigger' : orderQuantity > 0 ? 'Restock needed' : 'Trigger met, zero to order'),
    ];
  });
  sheet('Restock Detail', restockHeaders, detail, [62]);
  sheet('Controls', null, [
    ['Inventory & Restock Controls'], ['Planning month', month], ['Control', 'Value'],
    ['Reorder trigger / MOQ', { t: 'n', v: triggerRate / 100, z: '0.##%' }],
  ], [30, 22]);
  sheet('Audit', ['Check', 'Result', 'Notes'], [
    ['SKUs exported', rows.length, 'Full inventory, regardless of dashboard filters'],
    ['Comparison period coverage', snapshot.periodCovered ? 'Available' : 'Unavailable', [snapshot.periodStart, snapshot.periodEnd].filter(Boolean).join(' to ')],
    ['Shipment data through', demand?.asOf, 'Shipped orders grouped by purchase date'],
    ['Returns', 'Unavailable', 'Saved Amazon order report has no return counts'],
    ['Restock Actions', 'Export snapshot', 'Use Restock Detail for values recalculated after Controls edits'],
  ], [30, 24, 72]);
  sheet('Inventory Health', ['SKU', 'ASIN', 'Available', 'Inbound', 'Reserved', 'Stock Status', 'Listing Status'], rows.map(row => [
    row.sku, row.asin, row.available, row.inbound, row.reserved,
    row.available == null ? 'Unavailable' : row.available ? 'In stock' : 'Out of stock', row.listingStatus,
  ]));
  sheet('Restock Actions', restockHeaders,
    actions.map(({ row, plan }) => [...source(row).slice(0, 11), plan.quantity, plan.trigger, plan.orderQuantity, 'Restock needed']), [62]);
  sheet('SKU Detail', sourceHeaders, rows.map(source), [62]);
  sheet('Formulas', ['Field', 'Calculation'], [
    ['Target stock', `Same month last year units × ${restockTargetRate}%, rounded to nearest unit`],
    ['Reorder trigger / MOQ', 'Same month last year units × trigger rate, rounded to nearest unit'],
    ['Final order quantity', 'When stock is at or below the trigger, subtract trigger units from target stock, with a minimum of zero'],
  ], [30, 100]);
  sheet('Source Data', sourceHeaders, rows.map(source), [62]);
  return book;
}

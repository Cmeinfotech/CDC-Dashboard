"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { CalendarDays, Check, ChevronDown, Layers3, Search, X } from "lucide-react";
import { compactDate, dateKey, DateRangeCalendar, monthLabel } from "./DateRangeCalendar";

type DateRange = {
  availableRange: { startDate: string; endDate: string };
  setAvailableRange: (startDate: string, endDate: string) => void;
  startDate: string;
  endDate: string;
  rangeRevision: number;
  draftStartDate: string;
  draftEndDate: string;
  selectedProductParents: string[];
  setDraftDateRange: (startDate: string, endDate: string) => void;
  setSelectedProductParents: (parents: string[]) => void;
  applyDateRange: (startDate: string, endDate: string) => void;
  clearDateRange: () => void;
};

const GlobalDateRangeContext = createContext<DateRange | null>(null);

export function GlobalDateRangeProvider({ children, initialRange }: {
  children: React.ReactNode;
  initialRange?: { startDate: string; endDate: string };
}) {
  const [availableRange, setAvailableRangeState] = useState({ startDate: "", endDate: "" });
  const setAvailableRange = useCallback((startDate: string, endDate: string) => setAvailableRangeState(current => current.startDate === startDate && current.endDate === endDate ? current : { startDate, endDate }), []);
  const scoped = initialRange !== undefined;
  const [range, setRange] = useState(initialRange ?? { startDate: "", endDate: "" });
  const [rangeRevision, setRangeRevision] = useState(0);
  const [draftRange, setDraftRange] = useState(range);
  const [selectedProductParents, setSelectedProductParentsState] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = scoped ? null : JSON.parse(localStorage.getItem("cdc-dashboard-date-range") || "null");
      if (saved && typeof saved.startDate === "string" && typeof saved.endDate === "string") {
        const restored = { startDate: saved.startDate, endDate: saved.endDate };
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setRange(restored);
        setDraftRange(restored);
      }
      const savedProducts = JSON.parse(localStorage.getItem("cdc-dashboard-product-selection") || "[]");
      if (Array.isArray(savedProducts) && savedProducts.every((value) => typeof value === "string")) {
        // Restore saved product scope after hydration to keep server output stable.
        setSelectedProductParentsState(savedProducts);
      }
    } catch { /* Ignore unavailable or malformed saved filter state. */ }
  }, [scoped]);
  const setSelectedProductParents = useCallback((parents: string[]) => {
    setSelectedProductParentsState(parents);
    try { localStorage.setItem("cdc-dashboard-product-selection", JSON.stringify(parents)); } catch { /* The in-memory filter still works when storage is unavailable. */ }
  }, []);
  const value = useMemo(
    () => ({
      ...range,
      rangeRevision,
      availableRange,
      setAvailableRange,
      draftStartDate: draftRange.startDate,
      draftEndDate: draftRange.endDate,
      selectedProductParents,
      setDraftDateRange: (startDate: string, endDate: string) => setDraftRange({ startDate, endDate }),
      setSelectedProductParents,
      applyDateRange: (startDate: string, endDate: string) => {
        const appliedRange = { startDate, endDate };
        setRange(appliedRange);
        setRangeRevision(revision => revision + 1);
        setDraftRange(appliedRange);
        if (!scoped) {
          try { localStorage.setItem("cdc-dashboard-date-range", JSON.stringify(appliedRange)); } catch { /* The in-memory filter still works when storage is unavailable. */ }
        }
      },
      clearDateRange: () => {
        const cleared = { startDate: "", endDate: "" };
        setDraftRange(cleared);
        setRange(cleared);
        setRangeRevision(revision => revision + 1);
        if (!scoped) {
          try { localStorage.setItem("cdc-dashboard-date-range", JSON.stringify(cleared)); } catch { /* The in-memory filter still works when storage is unavailable. */ }
        }
      },
    }),
    [range, rangeRevision, draftRange, selectedProductParents, setSelectedProductParents, availableRange, setAvailableRange, scoped],
  );

  return <GlobalDateRangeContext.Provider value={value}>{children}</GlobalDateRangeContext.Provider>;
}

export function useGlobalDateRange() {
  const value = useContext(GlobalDateRangeContext);
  if (!value) throw new Error("useGlobalDateRange must be used inside GlobalDateRangeProvider");
  return value;
}

type ProductOption = { parent: string; name: string; children?: { asin: string; label?: string }[] };

export function GlobalProductFilter({ products }: { products: ProductOption[] }) {
  const { selectedProductParents: savedParents, setSelectedProductParents } = useGlobalDateRange();
  const singleProduct = usePathname() === "/amazon/sales-profit/details";
  const selectedProductParents = singleProduct ? savedParents.slice(-1) : savedParents;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const matches = products.filter((product) => `${product.parent} ${(product.children || []).map((child) => child.asin).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase()));
  const choose = (parent: string) => {
    if (singleProduct) {
      setSelectedProductParents([parent]);
      setOpen(false);
      return;
    }
    setSelectedProductParents(selectedProductParents.includes(parent) ? selectedProductParents.filter((value) => value !== parent) : [...selectedProductParents, parent]);
  };
  const selectedProduct = singleProduct ? products.find(product => product.parent === selectedProductParents[0]) : undefined;
  const selectionLabel = selectedProductParents.length ? `${selectedProductParents.length} products selected` : "All products";
  return <div className="global-product-filter" ref={root}>
    <button className="global-product-trigger" type="button" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((value) => !value)}>
      <Layers3 size={16} aria-hidden="true" /><span><b>Products</b><small title={selectedProduct?.name}>{selectedProduct?.name || (singleProduct ? selectedProductParents[0] : undefined) || selectionLabel}{!singleProduct && ` · ${products.length} available`}</small></span><ChevronDown size={15} />
    </button>
    {open && <div className="global-product-menu">
      <div className="global-product-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search parent or child ASIN…" aria-label="Search parent or child ASIN" /><kbd>{matches.length}</kbd></div>
      <div className="global-product-list" role="listbox" aria-multiselectable={!singleProduct}>
        <button type="button" role="option" aria-selected={!selectedProductParents.length} className={!selectedProductParents.length ? "selected" : ""} onClick={() => { setSelectedProductParents([]); if (singleProduct) setOpen(false); }}><span className="global-product-icon"><Layers3 size={15} /></span><span><b>All products</b><small>Use the full dashboard portfolio</small></span><span className={`global-product-checkbox ${!selectedProductParents.length ? "checked" : ""}`} aria-hidden="true">{!selectedProductParents.length && <Check size={12} />}</span></button>
        {matches.map(product => { const checked = selectedProductParents.includes(product.parent); return <button type="button" role="option" aria-selected={checked} className={checked ? "selected" : ""} key={product.parent} onClick={() => choose(product.parent)}><span><b>{product.name}</b><small>{product.parent} · {product.children?.length || 0} child ASINs</small></span><span className={`global-product-checkbox ${checked ? "checked" : ""}`} aria-hidden="true">{checked && <Check size={12} />}</span></button>; })}
        {!matches.length && <p className="global-product-empty">No products match that search.</p>}
      </div>
    </div>}
  </div>;
}

export function getAvailableDateRange(data: { dailySales?: { date: string }[]; monthlySales?: { month: string }[] } | null | undefined) {
  const dates = data?.dailySales?.length ? data.dailySales.map(row => row.date) : (data?.monthlySales || []).map(row => {
    const text = String(row.month || "").trim();
    if (/^\d{4}-\d{2}(-\d{2})?$/.test(text)) return text.length === 7 ? text + "-01" : text;
    const match = text.match(/^([a-z]{3,9})\s+(20\d{2})$/i);
    const month = match ? ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(match[1].slice(0, 3).toLowerCase()) : -1;
    return match && month >= 0 ? match[2] + "-" + String(month + 1).padStart(2, "0") + "-01" : "";
  });
  const sorted = dates.filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort();
  return { startDate: sorted[0] || "", endDate: sorted.at(-1) || "" };
}

export function GlobalDateRangeFilter({ products, defaultRange, showProducts = true }: { products?: ProductOption[]; defaultRange?: { startDate: string; endDate: string }; showProducts?: boolean } = {}) {
  const { startDate, endDate, draftStartDate, draftEndDate, setDraftDateRange, applyDateRange, clearDateRange, setAvailableRange } = useGlobalDateRange();
  const availableStart = defaultRange?.startDate || "", availableEnd = defaultRange?.endDate || "";
  useEffect(() => {
    setAvailableRange(availableStart, availableEnd);
  }, [availableStart, availableEnd, setAvailableRange]);
  const [remoteProducts, setRemoteProducts] = useState<ProductOption[]>([]);
  const [pickerMode, setPickerMode] = useState<"presets" | "calendar" | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const pickerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (products || !showProducts) return;
    const controller = new AbortController();
    fetch("/api/amazon/tracking-catalog", { cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error("Product list unavailable"); return response.json(); })
      .then((catalog) => {
        const groups = new Map<string, ProductOption>();
        for (const product of catalog.products || []) {
          for (const parent of product.parentAsins?.length ? product.parentAsins : [product.asin]) {
            const current = groups.get(parent) || { parent, name: product.title || parent, children: [] };
            if (product.parentage === "Parent") current.name = product.title || parent;
            if (product.parentAsins?.length) current.children = [...(current.children || []), { asin: product.asin }];
            groups.set(parent, current);
          }
        }
        setRemoteProducts([...groups.values()].sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => { if (!controller.signal.aborted) setRemoteProducts([]); });
    return () => controller.abort();
  }, [products, showProducts]);
  const invalid = Boolean(draftStartDate && draftEndDate && draftStartDate > draftEndDate);
  const applied = Boolean(startDate && endDate && startDate <= endDate);
  useEffect(() => {
    if (!pickerMode) return;
    const closeOutside = (event: PointerEvent) => { if (!pickerRef.current?.contains(event.target as Node)) setPickerMode(null); };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setPickerMode(null); };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("keydown", closeEscape); };
  }, [pickerMode]);
  const today = new Date();
  const selectDate = (key: string) => {
    if (!draftStartDate || draftEndDate) setDraftDateRange(key, "");
    else {
      const [first, last] = [draftStartDate, key].sort();
      applyDateRange(first, last);
      setPickerMode(null);
    }
  };
  const selectPreset = (preset: string, monthDate?: Date) => {
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let from = new Date(end);
    if (preset === "Yesterday") { from.setDate(from.getDate() - 1); end.setDate(end.getDate() - 1); }
    else if (preset === "This week") from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
    else if (preset === "Last week") { from.setDate(from.getDate() - ((from.getDay() + 6) % 7) - 7); end.setTime(from.getTime()); end.setDate(end.getDate() + 6); }
    else if (preset === "This month") from = new Date(end.getFullYear(), end.getMonth(), 1);
    else if (preset === "Last month") { from = new Date(end.getFullYear(), end.getMonth() - 1, 1); end.setTime(new Date(end.getFullYear(), end.getMonth(), 0).getTime()); }
    else if (preset === "This year — until today") from = new Date(end.getFullYear(), 0, 1);
    else if (preset === "Last 2 years") from = new Date(end.getFullYear() - 2, end.getMonth(), end.getDate());
    else if (preset === "Last 1 year") from = new Date(end.getFullYear() - 1, end.getMonth(), end.getDate());
    else if (monthDate) { from = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1); end.setTime(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getTime()); }
    else if (preset === "Total period") { clearDateRange(); setCalendarMonth(today); setPickerMode(null); return; }
    else if (preset !== "Today") return;
    const fromKey = dateKey(from); const toKey = dateKey(end);
    applyDateRange(fromKey, toKey);
    setCalendarMonth(from);
    setPickerMode(null);
  };
  const months = Array.from({ length: 12 }, (_, index) => new Date(today.getFullYear(), today.getMonth() - index, 1));
  const formatPeriodDate = (value: string) => new Date(value + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const hasDefault = Boolean(defaultRange?.startDate && defaultRange?.endDate);
  const periodLabel = applied ? formatPeriodDate(startDate) + " – " + formatPeriodDate(endDate) : hasDefault ? formatPeriodDate(defaultRange!.startDate) + " – " + formatPeriodDate(defaultRange!.endDate) : "All available dates";
  const handleClear = () => {
    clearDateRange();
  };

  return (
    <section className="global-date-filter" aria-label="Dashboard date range">
      <div className="global-date-title">
        <CalendarDays size={17} aria-hidden="true" />
        <span><b>Dashboard date range</b><strong className="global-date-period">{periodLabel}</strong></span>
      </div>
      {showProducts && <GlobalProductFilter products={products ?? remoteProducts} />}
      <div className="global-date-picker" ref={pickerRef}>
        <div className="global-date-picker-control">
          <button className="global-date-preset-toggle" type="button" aria-label="Choose a date preset" aria-expanded={pickerMode === "presets"} aria-haspopup="listbox" onClick={() => setPickerMode(pickerMode === "presets" ? null : "presets")}><ChevronDown size={14} /></button>
          <button className="global-date-picker-trigger" type="button" aria-expanded={pickerMode === "calendar"} aria-haspopup="dialog" onClick={() => { if (pickerMode !== "calendar") setCalendarMonth(draftStartDate ? new Date(`${draftStartDate}T12:00:00`) : hasDefault ? new Date(defaultRange!.endDate + "T12:00:00") : today); setPickerMode(pickerMode === "calendar" ? null : "calendar"); }}>
            <CalendarDays size={15} aria-hidden="true" /><span><small className="global-date-change-label">Change date range</small>{draftStartDate && draftEndDate ? `${compactDate(draftStartDate)} – ${compactDate(draftEndDate)}` : draftStartDate ? `${compactDate(draftStartDate)} – Select end date` : periodLabel}</span>
          </button>
        </div>
        {pickerMode === "presets" && <div className="global-date-presets-popover" role="listbox" aria-label="Date range presets">
          <div className="global-date-presets">
            <button type="button" onClick={() => selectPreset("Total period")}>Total period</button>
            <button type="button" onClick={() => selectPreset("Today")}>Today</button>
            <button type="button" onClick={() => selectPreset("Yesterday")}>Yesterday</button>
            <button type="button" onClick={() => selectPreset("This week")}>This week</button>
            <button type="button" onClick={() => selectPreset("Last week")}>Last week</button>
            <button type="button" onClick={() => selectPreset("This month")}>This month</button>
            <button type="button" onClick={() => selectPreset("Last month")}>Last month</button>
            <button type="button" onClick={() => selectPreset("This year — until today")}>This year — until today</button>
            <button type="button" onClick={() => selectPreset("Last 2 years")}>Last 2 years</button>
            <button type="button" onClick={() => selectPreset("Last 1 year")}>Last 1 year</button>
            <div className="global-date-months">{months.map((month) => <button type="button" key={dateKey(month)} onClick={() => selectPreset(monthLabel(month), month)}>{monthLabel(month)}</button>)}</div>
          </div>
        </div>}
        {pickerMode === "calendar" && <div className="global-date-calendar-popover" role="dialog" aria-label="Choose dashboard date range">
          <DateRangeCalendar month={calendarMonth} startDate={draftStartDate} endDate={draftEndDate} onMonthChange={setCalendarMonth} onSelect={selectDate} emptyLabel="Select a range or preset" />
        </div>}
      </div>
      <div className="global-date-actions">
        <button className="global-date-clear" type="button" onClick={handleClear}><X size={14} /> Clear filter</button>
      </div>
      {invalid && <span className="global-date-error" role="alert">End date must be on or after start date.</span>}
    </section>
  );
}

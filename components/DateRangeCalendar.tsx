import { ChevronLeft, ChevronRight } from "lucide-react";

export const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const monthLabel = (date: Date) => date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
export const compactDate = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: "numeric", day: "numeric", year: "numeric" }) : "";

export function DateRangeCalendar({ month, startDate, endDate, onMonthChange, onSelect, emptyLabel = "Select a start date", single = false, min, max }: {
  month: Date;
  startDate: string;
  endDate: string;
  onMonthChange: (month: Date) => void;
  onSelect: (date: string) => void;
  emptyLabel?: string;
  single?: boolean;
  min?: string;
  max?: string;
}) {
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (monthStart.getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, index) => new Date(monthStart.getFullYear(), monthStart.getMonth(), index - offset + 1));
  const today = dateKey(new Date());
  return <div className="global-date-calendar">
    <header>
      <button type="button" aria-label="Previous month" onClick={() => onMonthChange(new Date(monthStart.getFullYear(), monthStart.getMonth() - 1, 1))}><ChevronLeft size={17} /></button>
      <b aria-live="polite">{monthLabel(monthStart)}</b>
      <button type="button" aria-label="Next month" onClick={() => onMonthChange(new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1))}><ChevronRight size={17} /></button>
    </header>
    <div className="global-date-calendar-grid">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => <small key={day}>{day}</small>)}
      {cells.map(date => {
        const key = dateKey(date);
        const endpoint = key === startDate || key === endDate;
        const inRange = startDate && endDate && key > startDate && key < endDate;
        return <button type="button" key={key}
          className={`${date.getMonth() !== monthStart.getMonth() ? "is-outside " : ""}${endpoint ? "is-endpoint " : ""}${inRange ? "is-in-range" : ""}`}
          aria-label={date.toLocaleDateString(undefined, { dateStyle: "full" })} aria-current={key === today ? "date" : undefined}
          disabled={Boolean((min && key < min) || (max && key > max))} aria-pressed={endpoint} onClick={() => onSelect(key)}>{date.getDate()}</button>;
      })}
    </div>
    <div className="global-date-picker-selection" aria-live="polite">
      {startDate ? `${compactDate(startDate)}${single ? "" : endDate ? ` – ${compactDate(endDate)}` : " · Select end date"}` : emptyLabel}
    </div>
  </div>;
}

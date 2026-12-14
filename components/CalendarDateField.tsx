"use client";

import { useId, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { compactDate, DateRangeCalendar } from "./DateRangeCalendar";

export function CalendarDateField({ label, value, min, max, onChange }: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (date: string) => void;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [month, setMonth] = useState(() => new Date());

  function selectDate(date: string) {
    onChange(date);
    panel.current?.hidePopover();
    trigger.current?.focus();
  }

  return <div className="calendar-date-field">
    <span id={id + "-label"}>{label}</span>
    <button type="button" ref={trigger} className="calendar-date-field-trigger"
      aria-labelledby={id + "-label " + id + "-value"} aria-haspopup="dialog"
      popoverTarget={id} onClick={event => {
        setMonth(value ? new Date(value + "T12:00:00") : new Date());
        const bounds = event.currentTarget.getBoundingClientRect();
        const width = Math.min(320, window.innerWidth - 24);
        const popover = panel.current;
        if (!popover) return;
        popover.style.left = Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12)) + "px";
        popover.style.top = Math.max(12, Math.min(bounds.bottom + 4, window.innerHeight - 370)) + "px";
      }}>
      <CalendarDays size={15} aria-hidden="true" />
      <span id={id + "-value"}>{value ? compactDate(value) : "Select date"}</span>
    </button>
    <div className="global-date-calendar-popover calendar-date-field-popover" popover="auto" id={id} ref={panel}
      role="dialog" aria-label={label}>
      <DateRangeCalendar month={month} startDate={value} endDate="" single min={min} max={max}
        onMonthChange={setMonth} onSelect={selectDate} emptyLabel="Select a date" />
      {value && <button className="global-date-clear calendar-date-field-clear" type="button" onClick={() => selectDate("")}>Clear date</button>}
    </div>
  </div>;
}

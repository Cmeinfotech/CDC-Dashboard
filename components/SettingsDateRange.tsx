import { useState, type FormEvent } from 'react';
import { DateRangeCalendar } from './DateRangeCalendar';

export type SettingsRange = { startDate: string; endDate: string };

export function SettingsDateRange({ onContinue, onCancel }: {
  onContinue: (range: SettingsRange) => void;
  onCancel: () => void;
}) {
  const [month, setMonth] = useState(() => new Date());
  const [range, setRange] = useState<SettingsRange>({ startDate: '', endDate: '' });
  const { startDate, endDate } = range;

  function selectDate(date: string) {
    if (!startDate || endDate) {
      setRange({ startDate: date, endDate: '' });
      return;
    }
    const [first, last] = [startDate, date].sort();
    setRange({ startDate: first, endDate: last });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (endDate) onContinue(range);
  }

  return <form className="settings-date-range" onSubmit={submit}>
    <p>Select the date range these settings should apply to.</p>
    <div className="settings-date-calendar">
      <DateRangeCalendar month={month} startDate={startDate} endDate={endDate} onMonthChange={setMonth} onSelect={selectDate} />
    </div>
    <div className="sales-handling-actions">
      <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      <button type="submit" className="primary" disabled={!endDate}>Continue</button>
    </div>
  </form>;
}

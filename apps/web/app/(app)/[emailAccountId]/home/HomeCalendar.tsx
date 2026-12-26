import { addDays, format, isSameDay, parseISO } from "date-fns";
import {
  CalendarSearch,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import {
  WeekCalendar,
  type CalendarGridProps,
} from "../calendars/WeekCalendar";
import { Empty, SectionHeader } from "./HomeSection";
import styles from "./home.module.css";

export function HomeCalendar({
  day,
  now,
  onDay,
  grid,
  loading,
  error,
  retry,
}: {
  day: Date;
  now: Date;
  onDay: (date: Date) => void;
  grid: CalendarGridProps;
  loading: boolean;
  error: boolean;
  retry: () => void;
}) {
  const [reset, setReset] = useState(0);
  const today = isSameDay(day, now);
  const date = format(day, "yyyy-MM-dd");
  return (
    <>
      <SectionHeader tab="calendars">
        {error && (
          <button
            type="button"
            className={styles.warning}
            onClick={retry}
            title="Retry calendar sync"
            aria-label="Retry calendar sync"
          >
            <RefreshCw size={14} />
          </button>
        )}
        <div className={styles.dateControls}>
          <button
            type="button"
            title="Previous day"
            aria-label="Previous day"
            onClick={() => onDay(addDays(day, -1))}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            title="Go to today"
            aria-label="Go to today"
            onClick={() => {
              onDay(now);
              setReset((n) => n + 1);
            }}
          >
            {today ? "Today" : format(day, "MMM d")}
          </button>
          <button
            type="button"
            title="Next day"
            aria-label="Next day"
            onClick={() => onDay(addDays(day, 1))}
          >
            <ChevronRight size={15} />
          </button>
          <label className={styles.jumpDate} title="Jump to date">
            <CalendarSearch size={14} aria-hidden />
            <input
              type="date"
              aria-label="Jump to date"
              value={date}
              onClick={(event) => event.currentTarget.showPicker?.()}
              onChange={({ target }) => {
                if (target.value && target.validity.valid)
                  onDay(parseISO(target.value));
              }}
            />
          </label>
          <button
            type="button"
            disabled={!grid.writable}
            title="New event"
            aria-label="New event"
            onClick={() =>
              grid.onNew(day, today ? Math.min(now.getHours() + 1, 23) : 9)
            }
          >
            <Plus size={16} />
          </button>
        </div>
      </SectionHeader>
      {loading ? (
        <Empty loading>{null}</Empty>
      ) : (
        <WeekCalendar
          key={`${date}-${reset}`}
          {...grid}
          days={[day]}
          clock={now}
        />
      )}
    </>
  );
}

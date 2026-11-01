import { DateFormatter } from "../../services/date";
import { buildFromDateId } from "../../services/stats";
import type { DateId } from "../../services/types";

import s from "./TopMonths.module.css";

interface Period {
  _id: DateId;
  count: number;
  total: number;
}

/** The months with the most plays, as bars. */
export default function TopMonths({ periods }: { periods: Period[] }) {
  const max = Math.max(1, ...periods.map((p) => p.count));
  return (
    <ul className={s.list}>
      {periods.map((p) => (
        <li key={`${p._id.year}-${p._id.month}`}>
          <div className={s.head}>
            <span className={s.month}>
              {DateFormatter.toMonthStringYear(buildFromDateId(p._id))}
            </span>
            <span className={s.figure}>
              {p.count.toLocaleString()} plays ·{" "}
              {Math.floor((p.count / Math.max(1, p.total)) * 100)}%
            </span>
          </div>
          <span className={s.track} aria-hidden>
            <span
              className={s.bar}
              style={{ width: `${(p.count / max) * 100}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

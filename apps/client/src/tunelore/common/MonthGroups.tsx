import { Fragment, ReactNode } from "react";

import { groupByMonth } from "../months";

import s from "./MonthHeader.module.css";

interface MonthGroupsProps<T> {
  items: T[];
  date: (item: T) => string;
  children: (item: T) => ReactNode;
}

/** Renders a date-sorted list under one heading per month. */
export default function MonthGroups<T>({
  items,
  date,
  children,
}: MonthGroupsProps<T>) {
  return groupByMonth(items, date).map((g) => (
    <Fragment key={g.key}>
      <h3 className={s.root}>{g.label}</h3>
      <div>{g.items.map(children)}</div>
    </Fragment>
  ));
}

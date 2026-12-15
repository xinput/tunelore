import { Button, Chip } from "@mui/material";
import { useState } from "react";

import Loader from "../../components/Loader";
import { concertsApi } from "../api";
import MonthGroups from "../common/MonthGroups";
import RadarEmpty from "../common/RadarEmpty";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import type { ConcertListItemDto } from "../types";
import AddConcertDialog from "./AddConcertDialog";
import ConcertRow from "./ConcertRow";
import NextUpCard from "./NextUpCard";
import { concertStart } from "./status";

import month from "../common/MonthHeader.module.css";
import s from "./index.module.css";

export type MineView = "upcoming" | "past";

/** The user's tracked concerts: upcoming soonest first, or past by year. */
export default function MyConcerts({
  view,
  onView,
}: {
  view: MineView;
  onView: (v: MineView) => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const { data, error, reload } = useTuneloreFeed(concertsApi.mine);
  const years = new Map<string, ConcertListItemDto[]>();
  for (const i of data?.past ?? []) {
    const y = i.event.date.slice(0, 4);
    years.set(y, [...(years.get(y) ?? []), i]);
  }
  const [next, ...later] = data?.upcoming ?? [];

  const pill = (v: MineView, label: string, count: number) => (
    <Chip
      label={data ? `${label} · ${count}` : label}
      color={view === v ? "primary" : "default"}
      variant={view === v ? "filled" : "outlined"}
      aria-pressed={view === v}
      onClick={() => onView(v)}
    />
  );

  return (
    <>
      <div className={s.sortPills} role="group" aria-label="Show">
        {pill("upcoming", "Upcoming", data?.upcoming.length ?? 0)}
        {pill("past", "Past", data?.past.length ?? 0)}
        <Button
          className={s.addConcert}
          variant="contained"
          size="small"
          onClick={() => setAddOpen(true)}>
          Add concert
        </Button>
      </div>
      {!data && !error && <Loader />}
      {error && (
        <RadarEmpty
          text="Could not load your concerts."
          action={<Button onClick={reload}>Retry</Button>}
        />
      )}
      {data && view === "upcoming" && !next && (
        <RadarEmpty text="No upcoming concerts. Add one, or say you're going from Near you." />
      )}
      {data && view === "past" && data.past.length === 0 && (
        <RadarEmpty text="No past concerts yet. Import your history in Settings → Concerts." />
      )}
      {view === "upcoming" && next && (
        <>
          <NextUpCard item={next} />
          <MonthGroups items={later} date={(i) => concertStart(i.event)}>
            {(i) => <ConcertRow key={i.entry._id} item={i} />}
          </MonthGroups>
        </>
      )}
      {view === "past" &&
        [...years.entries()].map(([year, items]) => (
          <section key={year}>
            <h3 className={month.root}>{year}</h3>
            {items.map((i) => (
              <ConcertRow key={i.entry._id} item={i} past />
            ))}
          </section>
        ))}
      <AddConcertDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onTracked={reload}
      />
    </>
  );
}

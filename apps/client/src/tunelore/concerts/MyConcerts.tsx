import { Button } from "@mui/material";

import Loader from "../../components/Loader";
import { concertsApi } from "../api";
import MonthGroups from "../common/MonthGroups";
import RadarEmpty from "../common/RadarEmpty";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import type { ConcertListItemDto } from "../types";
import AddConcertDialog from "./AddConcertDialog";
import ConcertRow from "./ConcertRow";
import { concertStart } from "./status";

import s from "./index.module.css";

/** The user's tracked concerts: upcoming soonest first, then past by year. */
export default function MyConcerts({
  addOpen,
  onAddClose,
}: {
  addOpen: boolean;
  onAddClose: () => void;
}) {
  const { data, error, reload } = useTuneloreFeed(concertsApi.mine);
  const row = (i: ConcertListItemDto) => (
    <ConcertRow key={i.entry._id} item={i} />
  );
  const years = new Map<string, ConcertListItemDto[]>();
  for (const i of data?.past ?? []) {
    const y = i.event.date.slice(0, 4);
    years.set(y, [...(years.get(y) ?? []), i]);
  }

  return (
    <>
      {!data && !error && <Loader />}
      {error && <RadarEmpty text="Could not load your concerts." />}
      {data && data.upcoming.length === 0 && data.past.length === 0 && (
        <RadarEmpty text="No concerts yet. Add one, or import your history in Settings → Concerts." />
      )}
      {data && data.upcoming.length > 0 && (
        <MonthGroups items={data.upcoming} date={(i) => concertStart(i.event)}>
          {row}
        </MonthGroups>
      )}
      {[...years.entries()].map(([year, items]) => (
        <section key={year}>
          <h3 className={s.yearHeader}>{year}</h3>
          {items.map(row)}
        </section>
      ))}
      <AddConcertDialog
        open={addOpen}
        onClose={onAddClose}
        onTracked={reload}
      />
    </>
  );
}

export function AddConcertButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="contained" size="small" onClick={onClick}>
      Add concert
    </Button>
  );
}

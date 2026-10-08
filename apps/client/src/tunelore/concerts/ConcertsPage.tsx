import { Button } from "@mui/material";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import Loader from "../../components/Loader";
import { tuneloreApi } from "../api";
import MonthGroups from "../common/MonthGroups";
import RadarEmpty from "../common/RadarEmpty";
import RadarPage from "../common/RadarPage";
import SortSelect from "../common/SortSelect";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import type { EventFeedItem } from "../types";
import EventRow from "./EventRow";
import { removeHidden } from "./removeHidden";

type Sort = "soonest" | "plays";

export default function ConcertsPage() {
  const { data: events, error, mutate } = useTuneloreFeed(tuneloreApi.events);
  const [sort, setSort] = useState<Sort>("soonest");

  const visible = useMemo(() => {
    if (!events) {
      return [];
    }
    if (sort === "plays") {
      return [...events].sort(
        (a, b) => b.plays - a.plays || a.datetime.localeCompare(b.datetime),
      );
    }
    return events;
  }, [events, sort]);

  const row = (e: EventFeedItem) => (
    <EventRow
      key={e.id}
      event={e}
      onHidden={(ids) => mutate((list) => removeHidden(list, ids))}
    />
  );

  return (
    <RadarPage
      title="Concerts"
      subtitle="Upcoming concerts near you"
      cardTitle="Upcoming concerts"
      right={
        events ? (
          <SortSelect
            label="Sort by"
            value={sort}
            onChange={setSort}
            options={[
              { value: "soonest", label: "Soonest" },
              { value: "plays", label: "Most played" },
            ]}
          />
        ) : undefined
      }>
      {!events && !error && <Loader />}
      {error && <RadarEmpty text="Could not load concerts." />}
      {events && events.length === 0 && (
        <RadarEmpty
          text="No concerts near you yet. Check your location and radius in Settings → Radar."
          action={
            <Button component={Link} to="/settings/radar">
              Open Radar settings
            </Button>
          }
        />
      )}
      {sort === "soonest" ? (
        <MonthGroups items={visible} date={(e) => e.datetime}>
          {row}
        </MonthGroups>
      ) : (
        visible.map(row)
      )}
    </RadarPage>
  );
}

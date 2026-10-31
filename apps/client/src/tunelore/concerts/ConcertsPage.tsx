import { Button, Tab, Tabs } from "@mui/material";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import Loader from "../../components/Loader";
import { tuneloreApi } from "../api";
import MonthGroups from "../common/MonthGroups";
import RadarEmpty from "../common/RadarEmpty";
import RadarPage from "../common/RadarPage";
import SortSelect from "../common/SortSelect";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import type { EventFeedItem } from "../types";
import ConcertStats from "./ConcertStats";
import EventRow from "./EventRow";
import MyConcerts, { AddConcertButton } from "./MyConcerts";
import { removeHidden } from "./removeHidden";

import s from "./index.module.css";

type Sort = "soonest" | "plays";
type TabKey = "near" | "mine" | "stats";

const TABS: { key: TabKey; label: string }[] = [
  { key: "near", label: "Near you" },
  { key: "mine", label: "My concerts" },
  { key: "stats", label: "Stats" },
];

export default function ConcertsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key ??
    "near") as TabKey;
  const [addOpen, setAddOpen] = useState(false);

  return (
    <RadarPage
      title="Concerts"
      subtitle="Upcoming concerts near you and the ones you went to"
      cardTitle={TABS.find((t) => t.key === tab)!.label}
      right={
        tab === "mine" ? (
          <AddConcertButton onClick={() => setAddOpen(true)} />
        ) : undefined
      }>
      <Tabs
        className={s.tabs}
        value={tab}
        onChange={(_, v: TabKey) =>
          setParams(v === "near" ? {} : { tab: v }, { replace: true })
        }
        variant="scrollable"
        allowScrollButtonsMobile>
        {TABS.map((t) => (
          <Tab key={t.key} value={t.key} label={t.label} />
        ))}
      </Tabs>
      {tab === "near" && <NearYou />}
      {tab === "mine" && (
        <MyConcerts addOpen={addOpen} onAddClose={() => setAddOpen(false)} />
      )}
      {tab === "stats" && <ConcertStats />}
    </RadarPage>
  );
}

function NearYou() {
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
    <>
      {events && events.length > 0 && (
        <SortSelect
          label="Sort by"
          value={sort}
          onChange={setSort}
          options={[
            { value: "soonest", label: "Soonest" },
            { value: "plays", label: "Most played" },
          ]}
        />
      )}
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
    </>
  );
}

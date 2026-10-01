import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import Header from "../../components/Header";
import Loader from "../../components/Loader";
import { tuneloreApi } from "../api";
import EmptyFeed from "../common/EmptyFeed";
import SortSelect from "../common/SortSelect";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import EventCard from "./EventCard";

import s from "./index.module.css";

type Sort = "soonest" | "plays";

export default function ConcertsPage() {
  const { data: events, error } = useTuneloreFeed(tuneloreApi.events);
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

  return (
    <div>
      <Header
        title="Concerts"
        subtitle="Upcoming concerts near you"
        hideInterval
      />
      <div className={s.content}>
        {!events && !error && <Loader />}
        {error && <EmptyFeed text="Could not load concerts." />}
        {events && (
          <>
            <div className={s.toolbar}>
              <SortSelect
                value={sort}
                onChange={setSort}
                options={[
                  { value: "soonest", label: "Soonest" },
                  { value: "plays", label: "Most played" },
                ]}
              />
            </div>
            {events.length === 0 && (
              <div>
                <EmptyFeed text="No concerts near you yet. Check your location and radius in Settings → Radar." />
                <div style={{ textAlign: "center" }}>
                  <Link to="/settings/radar">Open Radar settings</Link>
                </div>
              </div>
            )}
            <div className={s.list}>
              {visible.map((e) => (
                <EventCard key={e.id} event={e} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

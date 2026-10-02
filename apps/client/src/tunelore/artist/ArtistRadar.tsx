import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import { tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import EventRow from "../concerts/EventRow";
import { removeHidden } from "../concerts/removeHidden";
import ReleaseRow from "../releases/ReleaseRow";

import s from "./index.module.css";

const MAX_ITEMS = 3;

export default function ArtistRadar({ artistId }: { artistId: string }) {
  const { data, mutate } = useTuneloreFeed(
    () => tuneloreApi.artistRadar(artistId),
    [artistId],
  );

  if (!data) {
    return null;
  }

  const releases = data.releases.slice(0, MAX_ITEMS);
  const events = data.events.slice(0, MAX_ITEMS);
  if (releases.length === 0 && events.length === 0) {
    return null;
  }

  return (
    <TitleCard title="Radar">
      {releases.length > 0 && (
        <div>
          <Text element="strong" size="normal">
            Latest releases
          </Text>
          {releases.map((release) => (
            <ReleaseRow key={release.id} release={release} />
          ))}
        </div>
      )}
      {events.length > 0 && (
        <div className={releases.length > 0 ? s.second : undefined}>
          <Text element="strong" size="normal">
            Upcoming concerts
          </Text>
          {events.map((event) => (
            <EventRow
              key={event.id}
              event={event}
              onHidden={(ids) =>
                mutate((d) => ({ ...d, events: removeHidden(d.events, ids) }))
              }
            />
          ))}
        </div>
      )}
    </TitleCard>
  );
}

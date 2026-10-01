import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import { tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import EventCard from "../concerts/EventCard";
import ReleaseCard from "../releases/ReleaseCard";

import s from "../concerts/index.module.css";

const MAX_ITEMS = 3;

export default function ArtistRadar({ artistId }: { artistId: string }) {
  const { data } = useTuneloreFeed(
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
        <div className={s.list}>
          <Text element="strong" size="normal">
            Latest releases
          </Text>
          {releases.map((release) => (
            <ReleaseCard key={release.id} release={release} />
          ))}
        </div>
      )}
      {events.length > 0 && (
        <div className={s.list}>
          <Text element="strong" size="normal">
            Upcoming concerts
          </Text>
          {events.map((event) => (
            <EventCard key={event.id} event={event} />
          ))}
        </div>
      )}
    </TitleCard>
  );
}

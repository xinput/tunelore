import ListRow from "../concerts/ListRow";
import { formatReleaseDate } from "../dates";
import { useExternalLink } from "../links";
import type { ReleaseFeedItem } from "../types";
import { isNewRelease, reasonLine } from "./releaseLines";

const TYPE_LABELS = { album: "Album", single: "Single", ep: "EP" } as const;

/** A release in the feed; the row opens it in Spotify. */
export default function ReleaseRow({ release }: { release: ReleaseFeedItem }) {
  const external = useExternalLink();
  // Year-only dates have no day for the date block, so they go in the line.
  const fullDate = /^\d{4}-\d{2}-\d{2}$/.test(release.releaseDate);
  return (
    <ListRow
      href={external(release.spotifyUrl)}
      date={release.releaseDate}
      title={release.title}
      lines={[
        fullDate
          ? release.artistName
          : `${release.artistName} · ${formatReleaseDate(release.releaseDate)}`,
        reasonLine(release.reasons),
      ]}
      posterSrc={release.coverUrl}
      square
      badge={TYPE_LABELS[release.type]}
      isNew={isNewRelease(release, new Date())}
    />
  );
}

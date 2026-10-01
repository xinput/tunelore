import { Fragment } from "react";

import ArtistLink from "../common/ArtistLink";
import type { EventFeedItem } from "../types";

export default function EventArtists({
  artists,
}: {
  artists: EventFeedItem["artists"];
}) {
  return (
    <>
      {artists.map((a, i) => (
        <Fragment key={`${i}-${a.name}`}>
          {i > 0 && ", "}
          <ArtistLink id={a.artistId} name={a.name} />
        </Fragment>
      ))}
    </>
  );
}

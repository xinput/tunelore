import { useState } from "react";

import { getEventTitle } from "../eventTitle";
import type { EventFeedItem } from "../types";
import EventDetailSheet from "./EventDetailSheet";
import { playsLine } from "./listing";
import ListRow from "./ListRow";

/** A concert near the user; tapping it opens the details sheet (tickets, calendar, going). */
export default function EventRow({
  event,
  onHidden,
}: {
  event: EventFeedItem;
  onHidden?: (eventIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [going, setGoing] = useState(Boolean(event.going));
  const km = `${Math.round(event.distanceKm)} km`;
  const where = [event.venueName, event.venueCity, km]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <ListRow
        onClick={() => setOpen(true)}
        date={event.datetime}
        title={getEventTitle(event)}
        lines={[where, playsLine(event.plays, event.isFestival)]}
        posterSrc={event.thumbUrl}
        going={going}
        badge={event.isFestival ? "Festival" : undefined}
      />
      <EventDetailSheet
        event={event}
        open={open}
        onClose={() => setOpen(false)}
        onHidden={onHidden}
        onGoing={() => setGoing(true)}
      />
    </>
  );
}

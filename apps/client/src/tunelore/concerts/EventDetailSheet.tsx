import { Button, Drawer, Typography } from "@mui/material";

import { formatEventDateTime } from "../dates";
import { getEventTitle } from "../eventTitle";
import { downloadIcs } from "../ics";
import type { EventFeedItem } from "../types";
import EventArtists from "./EventArtists";

import s from "./index.module.css";

interface EventDetailSheetProps {
  event: EventFeedItem;
  open: boolean;
  onClose: () => void;
}

export default function EventDetailSheet({
  event,
  open,
  onClose,
}: EventDetailSheetProps) {
  const title = getEventTitle(event);
  const link = event.ticketUrl || event.eventUrl;
  const venue = [event.venueName, event.venueCity].filter(Boolean).join(", ");

  return (
    <Drawer anchor="bottom" open={open} onClose={onClose}>
      <div className={s.sheet}>
        {event.thumbUrl && (
          <img
            className={s.poster}
            alt={title}
            src={event.thumbUrl}
            onError={(ev) => {
              if (!ev.currentTarget.src.endsWith("/no_data.png")) {
                ev.currentTarget.src = "/no_data.png";
              }
            }}
          />
        )}
        <div>
          <Typography variant="h6" sx={{ fontWeight: 700 }}>
            {title}
          </Typography>
          <Typography color="text.secondary">
            {formatEventDateTime(event.datetime)}
          </Typography>
          {venue && <Typography color="text.secondary">{venue}</Typography>}
          <Typography color="text.secondary">
            {`${Math.round(event.distanceKm)} km`}
          </Typography>
        </div>
        {event.artists.length > 0 && (
          <div>
            <Typography variant="caption" color="text.secondary">
              {event.isFestival ? "Artists" : "Performers"}
            </Typography>
            <Typography>
              <EventArtists artists={event.artists} />
            </Typography>
          </div>
        )}
        {link && (
          <Button
            variant={event.ticketUrl ? "contained" : "outlined"}
            href={link}
            target="_blank"
            rel="noreferrer">
            {event.ticketUrl ? "Get tickets" : "Event info"}
          </Button>
        )}
        <Button variant="outlined" onClick={() => downloadIcs(event)}>
          Add to calendar
        </Button>
      </div>
    </Drawer>
  );
}

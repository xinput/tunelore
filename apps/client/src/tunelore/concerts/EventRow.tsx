import { CalendarMonth, InfoOutlined } from "@mui/icons-material";
import { Button, Chip, IconButton, Tooltip } from "@mui/material";
import { ReactNode, useState } from "react";

import CoverPlay from "../common/CoverPlay";
import RadarRow from "../common/RadarRow";
import { formatEventDateTime } from "../dates";
import { getEventTitle } from "../eventTitle";
import { downloadIcs } from "../ics";
import type { EventFeedItem } from "../types";
import EventArtists from "./EventArtists";
import EventDetailSheet from "./EventDetailSheet";

import s from "./index.module.css";

export default function EventRow({ event }: { event: EventFeedItem }) {
  const [open, setOpen] = useState(false);
  const title = getEventTitle(event);
  const link = event.ticketUrl || event.eventUrl;
  const date = formatEventDateTime(event.datetime);
  const km = `${Math.round(event.distanceKm)} km`;
  const meta = [date, event.venueCity, event.venueName, km].filter(Boolean);

  const lines: ReactNode[] = [meta.join(" · ")];
  const lineTitles = [meta.join(" · ")];
  if (event.artists.length > 0) {
    lines.push(<EventArtists key="artists" artists={event.artists} />);
    lineTitles.push(event.artists.map((a) => a.name).join(", "));
  }

  return (
    <>
      <RadarRow
        media={<CoverPlay src={event.thumbUrl} alt="" />}
        title={
          event.isFestival ? (
            <span className={s.titleLine}>
              <Chip
                size="small"
                variant="outlined"
                label="Festival"
                sx={{ flexShrink: 0 }}
              />
              <span className={s.titleText}>{title}</span>
            </span>
          ) : (
            title
          )
        }
        titleAttr={title}
        lines={lines}
        lineTitles={lineTitles}
        actions={
          <>
            {link && (
              <Button
                size="small"
                variant="outlined"
                component="a"
                href={link}
                target="_blank"
                rel="noreferrer">
                {event.ticketUrl ? "Tickets" : "Info"}
              </Button>
            )}
            <Tooltip title="Add to calendar">
              <IconButton
                aria-label={`Add ${title} to calendar`}
                onClick={() => downloadIcs(event)}>
                <CalendarMonth />
              </IconButton>
            </Tooltip>
            <Tooltip title="Details">
              <IconButton
                aria-label={`Details for ${title}`}
                onClick={() => setOpen(true)}>
                <InfoOutlined />
              </IconButton>
            </Tooltip>
          </>
        }
      />
      <EventDetailSheet
        event={event}
        open={open}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

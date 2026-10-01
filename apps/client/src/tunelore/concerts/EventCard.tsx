import { CalendarMonth } from "@mui/icons-material";
import { Button, IconButton, Tooltip } from "@mui/material";
import { useState } from "react";

import { getEventTitle } from "../eventTitle";
import { downloadIcs } from "../ics";
import type { EventFeedItem } from "../types";
import EventArtists, { formatEventDateTime } from "./EventArtists";
import EventDetailSheet from "./EventDetailSheet";

import s from "./index.module.css";

export default function EventCard({ event }: { event: EventFeedItem }) {
  const [open, setOpen] = useState(false);
  const title = getEventTitle(event);
  const link = event.ticketUrl || event.eventUrl;

  return (
    <>
      <div
        className={`${s.card} ${event.isFestival ? s.festival : ""}`}
        role="button"
        tabIndex={0}
        onClick={() => setOpen(true)}
        onKeyDown={(ev) => {
          if (ev.target === ev.currentTarget && ev.key === "Enter") {
            setOpen(true);
          }
        }}>
        <img
          className={s.thumb}
          alt={title}
          src={event.thumbUrl ?? "/no_data.png"}
          onError={(ev) => {
            if (!ev.currentTarget.src.endsWith("/no_data.png")) {
              ev.currentTarget.src = "/no_data.png";
            }
          }}
          height={64}
          width={64}
        />
        <div className={s.info}>
          <span className={s.title} title={title}>
            {title}
          </span>
          <div className={s.meta}>
            <span>{formatEventDateTime(event.datetime, false)}</span>
            {event.venueCity && <span>{event.venueCity}</span>}
            {event.venueName && <span>{event.venueName}</span>}
            <span>{`${Math.round(event.distanceKm)} km`}</span>
          </div>
          <EventArtists artists={event.artists} />
        </div>
        <div className={s.actions} onClick={(ev) => ev.stopPropagation()}>
          {link && (
            <Button
              size="small"
              variant={event.ticketUrl ? "contained" : "outlined"}
              href={link}
              target="_blank"
              rel="noreferrer">
              {event.ticketUrl ? "Tickets" : "Info"}
            </Button>
          )}
          <Tooltip title="Add to calendar">
            <IconButton
              size="small"
              aria-label="Add to calendar"
              onClick={() => downloadIcs(event)}>
              <CalendarMonth fontSize="small" />
            </IconButton>
          </Tooltip>
        </div>
      </div>
      <EventDetailSheet
        event={event}
        open={open}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

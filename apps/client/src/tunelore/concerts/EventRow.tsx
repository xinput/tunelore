import {
  CalendarMonth,
  ConfirmationNumberOutlined,
  InfoOutlined,
} from "@mui/icons-material";
import { Button, IconButton, Tooltip, useMediaQuery } from "@mui/material";
import { ReactNode, useState } from "react";

import CoverPlay from "../common/CoverPlay";
import RadarRow from "../common/RadarRow";
import { formatEventDateTime } from "../dates";
import { getEventTitle } from "../eventTitle";
import { downloadIcs } from "../ics";
import { useExternalLink } from "../links";
import type { EventFeedItem } from "../types";
import EventArtists from "./EventArtists";
import EventDetailSheet from "./EventDetailSheet";

export default function EventRow({
  event,
  onHidden,
}: {
  event: EventFeedItem;
  onHidden?: (eventIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [going, setGoing] = useState(Boolean(event.going));
  const external = useExternalLink();
  // Phones: icon-only actions so the title keeps its room; calendar lives in the details sheet
  const compact = useMediaQuery("(max-width: 600px)");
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
        media={
          <CoverPlay
            src={event.thumbUrl}
            alt=""
            badge={going ? "Going" : event.isFestival ? "Festival" : undefined}
          />
        }
        title={title}
        titleAttr={title}
        lines={lines}
        lineTitles={lineTitles}
        actions={
          <>
            {link &&
              (compact ? (
                <Tooltip title={event.ticketUrl ? "Tickets" : "Info"}>
                  <IconButton
                    component="a"
                    {...external(link)}
                    aria-label={`${event.ticketUrl ? "Tickets" : "Info"} for ${title}`}>
                    <ConfirmationNumberOutlined />
                  </IconButton>
                </Tooltip>
              ) : (
                <Button
                  size="small"
                  variant="outlined"
                  component="a"
                  {...external(link)}>
                  {event.ticketUrl ? "Tickets" : "Info"}
                </Button>
              ))}
            {!compact && (
              <Tooltip title="Add to calendar">
                <IconButton
                  aria-label={`Add ${title} to calendar`}
                  onClick={() => downloadIcs(event)}>
                  <CalendarMonth />
                </IconButton>
              </Tooltip>
            )}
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
        onHidden={onHidden}
        onGoing={() => setGoing(true)}
      />
    </>
  );
}

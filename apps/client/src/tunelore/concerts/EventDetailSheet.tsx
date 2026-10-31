import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  SwipeableDrawer,
  Typography,
} from "@mui/material";
import { useState } from "react";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { concertsApi, tuneloreApi } from "../api";
import ArtistLink from "../common/ArtistLink";
import { formatEventDateTime } from "../dates";
import { getEventTitle } from "../eventTitle";
import { downloadIcs } from "../ics";
import { useExternalLink } from "../links";
import type { EventFeedItem } from "../types";

import s from "./index.module.css";

interface EventDetailSheetProps {
  event: EventFeedItem;
  open: boolean;
  onClose: () => void;
  /** Called with the hidden event ids after "not this artist", so the list can drop them. */
  onHidden?: (eventIds: string[]) => void;
  /** Called after "I'm going", so the list can show the badge. */
  onGoing?: (eventId: string) => void;
}

export default function EventDetailSheet({
  event,
  open,
  onClose,
  onHidden,
  onGoing,
}: EventDetailSheetProps) {
  const dispatch = useAppDispatch();
  const external = useExternalLink();
  const [hiding, setHiding] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<
    EventFeedItem["artists"][number] | null
  >(null);
  const [tracking, setTracking] = useState(false);
  const [going, setGoing] = useState(Boolean(event.going));
  const title = getEventTitle(event);

  const imGoing = async () => {
    setTracking(true);
    try {
      await concertsApi.track({ eventId: event.id });
      setGoing(true);
      onGoing?.(event.id);
      dispatch(
        alertMessage({ level: "success", message: "Added to My concerts." }),
      );
    } catch {
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not track the concert.",
        }),
      );
    } finally {
      setTracking(false);
    }
  };
  const link = event.ticketUrl || event.eventUrl;
  const venue = [event.venueName, event.venueCity].filter(Boolean).join(", ");

  const notThisArtist = async (artist: EventFeedItem["artists"][number]) => {
    setConfirming(null);
    setHiding(artist.name);
    try {
      await tuneloreApi.hideEvents(artist.eventIds);
      dispatch(
        alertMessage({
          level: "info",
          message: `Hidden for ${artist.name}. Restore it in Settings → Radar.`,
        }),
      );
      onClose();
      onHidden?.(artist.eventIds);
    } catch {
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not hide this concert",
        }),
      );
    } finally {
      setHiding(null);
    }
  };

  return (
    <SwipeableDrawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      // Swipe down closes the sheet
      onOpen={() => {}}
      disableSwipeToOpen
      disableDiscovery>
      <div className={s.sheet}>
        <div className={s.handle} aria-hidden />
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
        </div>
        {event.artists.length > 0 && (
          <div>
            <Typography variant="caption" color="text.secondary">
              {event.isFestival ? "Artists" : "Performers"}
            </Typography>
            <ul className={s.artistList}>
              {event.artists.map((a) => (
                <li key={a.name} className={s.artistItem}>
                  <Typography
                    component="span"
                    className={s.artistName}
                    title={a.name}>
                    <ArtistLink id={a.artistId} name={a.name} />
                  </Typography>
                  {onHidden && a.eventIds.length > 0 && (
                    <Button
                      size="small"
                      variant="outlined"
                      color="error"
                      disabled={hiding !== null}
                      aria-label={`${a.name} is not this artist, hide this concert for ${a.name}`}
                      onClick={() => setConfirming(a)}>
                      Not this artist
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {link && (
          <Button
            variant={event.ticketUrl ? "contained" : "outlined"}
            {...external(link)}>
            {event.ticketUrl ? "Get tickets" : "Event info"}
          </Button>
        )}
        <Button variant="outlined" onClick={() => downloadIcs(event)}>
          Add to calendar
        </Button>
        {event.provider === "eventim" && (
          <Button
            variant="outlined"
            disabled={going || tracking}
            onClick={() => void imGoing()}>
            {going ? "Going" : "I'm going"}
          </Button>
        )}
      </div>
      <Dialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        aria-labelledby="not-this-artist-title">
        <DialogTitle id="not-this-artist-title">
          Hide this concert for {confirming?.name}?
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            Use this when the concert belongs to a different artist with the
            same name. Tunelore hides it from your concerts and sends no
            notification for it. You can restore it in Settings → Radar.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setConfirming(null)}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={() => confirming && void notThisArtist(confirming)}>
            Hide concert
          </Button>
        </DialogActions>
      </Dialog>
    </SwipeableDrawer>
  );
}

import { Button, Chip, MenuItem, Rating, TextField } from "@mui/material";
import { isAxiosError } from "axios";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import Header from "../../components/Header";
import Loader from "../../components/Loader";
import TitleCard from "../../components/TitleCard";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { apiAsset, concertsApi } from "../api";
import RadarEmpty from "../common/RadarEmpty";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import { formatEventDateTime } from "../dates";
import { downloadIcs } from "../ics";
import type { ConcertEntryDto, ConcertStatus } from "../types";
import PosterPicker from "./PosterPicker";
import SetlistBlock from "./SetlistBlock";
import { concertStart, statusLabel, toIcsEvent } from "./status";

import s from "./index.module.css";

const STATUSES: ConcertStatus[] = ["planning", "completed", "dropped"];

/** A tracked or found concert: poster, lineup, setlists and the user's own entry. */
export default function ConcertDetailPage() {
  const { key = "" } = useParams();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { data, error, reload } = useTuneloreFeed(
    () => concertsApi.detail(key),
    [key],
  );
  const { data: status } = useTuneloreFeed(concertsApi.status);
  const [picker, setPicker] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const notify = (level: "info" | "error" | "success", message: string) =>
    dispatch(alertMessage({ level, message }));

  if (error) return <RadarEmpty text="Concert not found." />;
  if (!data) return <Loader />;
  const { event, entries } = data;
  const entry = entries[0];
  const tracked = entries.length > 0;
  const days = event.endDate
    ? `${event.date} – ${event.endDate}`
    : formatEventDateTime(concertStart(event));

  const refresh = async () => {
    setRefreshing(true);
    try {
      const r = await concertsApi.refresh(key);
      notify(
        "info",
        r.data.result === "updated" ? "Setlists updated." : "No new setlists.",
      );
      reload();
    } catch (e) {
      const code = isAxiosError(e) ? e.response?.status : undefined;
      notify(
        "error",
        code === 429
          ? "Checked a moment ago. Try again in a few minutes."
          : "setlist.fm is unavailable right now.",
      );
    } finally {
      setRefreshing(false);
    }
  };

  const hideStage = async (venueId: string) => {
    await concertsApi.hideStage(key, venueId);
    reload();
  };

  const remove = async (e: ConcertEntryDto) => {
    await concertsApi.deleteEntry(e._id);
    navigate("/concerts?tab=mine");
  };

  return (
    <div>
      <Header
        title={event.title}
        subtitle={[days, event.venueName, event.city]
          .filter(Boolean)
          .join(" · ")}
        hideInterval
      />
      <div className={s.detail}>
        <TitleCard noBorder title="Concert">
          <div className={s.detailTop}>
            <div className={s.posterBox}>
              {data.posterUrl ? (
                <img
                  className={s.poster}
                  src={apiAsset(data.posterUrl)!}
                  alt={`Poster of ${event.title}`}
                />
              ) : (
                <div className={s.posterEmpty}>No poster</div>
              )}
              {tracked && (
                <Button size="small" onClick={() => setPicker(true)}>
                  Find poster
                </Button>
              )}
            </div>
            <div className={s.detailInfo}>
              <div className={s.chips}>
                {event.isFestival && <Chip size="small" label="Festival" />}
                {!event.eventimListed && (
                  <Chip size="small" label="Not on Eventim anymore" />
                )}
              </div>
              <ul className={s.lineup}>
                {event.artists.map((a) => (
                  <li key={a.name}>
                    {a.name}
                    {a.headliner && !event.isFestival && (
                      <span className={s.songNote}> · headliner</span>
                    )}
                  </li>
                ))}
              </ul>
              {event.info && <p className={s.note}>{event.info}</p>}
              <div className={s.chips}>
                {event.ticketUrl && (
                  <Button
                    size="small"
                    variant="outlined"
                    href={event.ticketUrl}
                    target="_blank"
                    rel="noreferrer">
                    Tickets
                  </Button>
                )}
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => downloadIcs(toIcsEvent(event))}>
                  Add to calendar
                </Button>
                {status?.setlistfm && (
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={refreshing}
                    onClick={() => void refresh()}>
                    Refresh setlist
                  </Button>
                )}
              </div>
              {entry ? (
                <EntryEditor
                  key={entry._id}
                  entry={entry}
                  onSaved={reload}
                  onDelete={() => void remove(entry)}
                />
              ) : (
                <TrackButton eventKey={key} onTracked={reload} />
              )}
            </div>
          </div>
        </TitleCard>
        <TitleCard noBorder title="Setlists">
          <SetlistBlock
            event={event}
            canEdit={tracked}
            onHideStage={(v) => void hideStage(v)}
          />
        </TitleCard>
        <Link to="/concerts?tab=mine">Back to My concerts</Link>
      </div>
      <PosterPicker
        eventKey={key}
        open={picker}
        searchEnabled={Boolean(status?.degoog)}
        onClose={() => setPicker(false)}
        onChanged={reload}
        onError={(m) => notify("error", m)}
      />
    </div>
  );
}

function TrackButton({
  eventKey,
  onTracked,
}: {
  eventKey: string;
  onTracked: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="contained"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        concertsApi
          .track({ key: eventKey })
          .then(onTracked)
          .finally(() => setBusy(false));
      }}>
      Track concert
    </Button>
  );
}

function EntryEditor({
  entry,
  onSaved,
  onDelete,
}: {
  entry: ConcertEntryDto;
  onSaved: () => void;
  onDelete: () => void;
}) {
  const [notes, setNotes] = useState(entry.notes);
  useEffect(() => setNotes(entry.notes), [entry.notes]);
  const save = (patch: Parameters<typeof concertsApi.updateEntry>[1]) =>
    concertsApi.updateEntry(entry._id, patch).then(onSaved);

  return (
    <div className={s.entry}>
      <TextField
        select
        size="small"
        label="Status"
        value={entry.status}
        onChange={(e) =>
          void save({ status: e.target.value as ConcertStatus })
        }>
        {STATUSES.map((st) => (
          <MenuItem key={st} value={st}>
            {statusLabel(st)}
          </MenuItem>
        ))}
      </TextField>
      <Rating
        max={10}
        precision={0.5}
        value={entry.score}
        onChange={(_, v) => void save({ score: v })}
        aria-label="Rating"
      />
      <TextField
        size="small"
        label="Notes"
        multiline
        minRows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => notes !== entry.notes && void save({ notes })}
      />
      <Button size="small" color="inherit" onClick={onDelete}>
        Remove from My concerts
      </Button>
    </div>
  );
}

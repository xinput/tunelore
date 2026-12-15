import {
  CalendarMonthOutlined,
  ChevronLeft,
  ConfirmationNumberOutlined,
  EditOutlined,
  EventOutlined,
  FestivalOutlined,
  ImageOutlined,
  IosShare,
  PlaceOutlined,
  Refresh,
} from "@mui/icons-material";
import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Rating,
  TextField,
  useMediaQuery,
} from "@mui/material";
import { isAxiosError } from "axios";
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link, useNavigate, useParams } from "react-router-dom";

import Loader from "../../components/Loader";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { selectUser } from "../../services/redux/modules/user/selector";
import { useAppDispatch } from "../../services/redux/tools";
import { apiAsset, concertsApi } from "../api";
import RadarEmpty from "../common/RadarEmpty";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import { formatEventDateTime } from "../dates";
import { downloadIcs } from "../ics";
import ShareConcertDialog from "../shareConcert/ShareConcertDialog";
import type { ConcertEntryDto } from "../types";
import ActAvatar from "./ActAvatar";
import { answerDidYouGo } from "./DidYouGoCard";
import { editErrorMessage } from "./editError";
import FestivalNameDialog from "./FestivalNameDialog";
import ManualConcertForm from "./ManualConcertForm";
import PosterPicker from "./PosterPicker";
import SetlistBlock from "./SetlistBlock";
import {
  concertStart,
  hasStarted,
  isPast,
  listingNote,
  scoreFromStars,
  starsFromScore,
  toIcsEvent,
  whenLabel,
} from "./status";

import s from "./index.module.css";

/** A tracked or found concert: poster, lineup, setlists and the user's own entry. */
export default function ConcertDetailPage() {
  const { key = "" } = useParams();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const {
    data,
    error,
    status: loadStatus,
    reload,
  } = useTuneloreFeed(() => concertsApi.detail(key), [key]);
  const { data: status } = useTuneloreFeed(concertsApi.status);
  const [picker, setPicker] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [naming, setNaming] = useState(false);
  const [editing, setEditing] = useState(false);
  /** Entry waiting for "Remove" to be confirmed; didntGo words it as the answer. */
  const [removing, setRemoving] = useState<{
    entry: ConcertEntryDto;
    didntGo: boolean;
  } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const phone = useMediaQuery("(max-width: 600px)");
  const notify = (level: "info" | "error" | "success", message: string) =>
    dispatch(alertMessage({ level, message }));

  if (error) {
    return loadStatus === 404 ? (
      <RadarEmpty text="Concert not found." />
    ) : (
      <RadarEmpty
        text="Could not load this concert."
        action={<Button onClick={reload}>Retry</Button>}
      />
    );
  }
  if (!data) return <Loader />;
  const { event, entries } = data;
  const entry = entries[0];
  const tracked = entries.length > 0;
  // Shared manual events can only be edited by the person who added them.
  const canEdit =
    tracked && (!event.createdBy || event.createdBy === user?._id);
  const now = new Date();
  const past = isPast(event, now);
  const started = hasStarted(event, now);
  const days = event.endDate
    ? `${event.date} – ${event.endDate}`
    : formatEventDateTime(concertStart(event));
  const place = [event.venueName, event.city].filter(Boolean).join(" · ");
  const note = past ? null : listingNote(event);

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
          : code === 404
            ? "Track this concert to refresh its setlists."
            : "setlist.fm is unavailable right now.",
      );
    } finally {
      setRefreshing(false);
    }
  };

  const hideStage = async (venueId: string) => {
    try {
      await concertsApi.hideStage(key, venueId);
      reload();
    } catch (e) {
      notify("error", editErrorMessage(e, "Could not hide the stage."));
    }
  };

  const remove = async (e: ConcertEntryDto, didntGo: boolean) => {
    setRemoveBusy(true);
    try {
      await answerDidYouGo(e._id, false);
      setRemoving(null);
      navigate("/concerts?tab=mine");
    } catch {
      notify(
        "error",
        didntGo
          ? "Could not save your answer."
          : "Could not remove the concert.",
      );
    } finally {
      setRemoveBusy(false);
    }
  };

  return (
    <div className={s.detailPage}>
      <Link
        to="/concerts?tab=mine"
        className={s.back}
        aria-label="Back to My concerts">
        <ChevronLeft fontSize="small" />
        <span className={s.backText}>My concerts</span>
      </Link>
      <div className={s.detailGrid}>
        <div className={s.detailSide}>
          <div className={s.posterHero}>
            {data.posterUrl ? (
              <img
                className={s.posterImage}
                src={apiAsset(data.posterUrl)!}
                alt={`Poster of ${event.title}`}
              />
            ) : (
              <div className={s.posterPlaceholder}>No poster</div>
            )}
            {tracked && (
              <button
                type="button"
                className={s.posterButton}
                onClick={() => setPicker(true)}>
                <ImageOutlined fontSize="small" />
                {data.posterUrl ? "Change poster" : "Find poster"}
              </button>
            )}
          </div>
          <section className={`${s.card} ${s.entryCard}`}>
            <h2 className={s.cardTitle}>Your concert</h2>
            {entry ? (
              <EntryEditor
                key={entry._id}
                entry={entry}
                awaitingAnswer={entry.status === "planning" && past}
                onSaved={reload}
                onDidntGo={() => setRemoving({ entry, didntGo: true })}
                onError={(m) => notify("error", m)}
              />
            ) : (
              <TrackButton
                eventKey={key}
                onTracked={reload}
                onError={(m) => notify("error", m)}
              />
            )}
          </section>
          {entry && (
            <button
              type="button"
              className={s.removeButton}
              onClick={() => setRemoving({ entry, didntGo: false })}>
              Remove from My concerts
            </button>
          )}
        </div>
        <div className={s.detailMain}>
          <section className={s.detailHead}>
            <div className={s.chips}>
              <span className={past ? s.whenPast : s.whenUpcoming}>
                {whenLabel(event, now)}
              </span>
              {event.isFestival && <Chip size="small" label="Festival" />}
              {note && <Chip size="small" label={note} />}
            </div>
            <h1 className={s.detailTitle}>{event.title}</h1>
            <div className={s.detailMeta}>
              <span>
                <CalendarMonthOutlined fontSize="small" />
                {days}
              </span>
              {place && (
                <span>
                  <PlaceOutlined fontSize="small" />
                  {place}
                </span>
              )}
              {event.sourceUrl && (
                <a href={event.sourceUrl} target="_blank" rel="noreferrer">
                  concertarchives.org
                </a>
              )}
            </div>
          </section>
          <div className={s.detailActions}>
            {!past && event.ticketUrl && (
              <Button
                variant="contained"
                href={event.ticketUrl}
                target="_blank"
                rel="noreferrer"
                startIcon={<ConfirmationNumberOutlined />}>
                Tickets
              </Button>
            )}
            {!past && (
              <Button
                variant="outlined"
                onClick={() => downloadIcs(toIcsEvent(event))}
                startIcon={<EventOutlined />}>
                Calendar
              </Button>
            )}
            <Button
              variant="outlined"
              onClick={() => setSharing(true)}
              startIcon={<IosShare />}>
              Share
            </Button>
            {canEdit && (!event.isFestival || event.originalTitle) && (
              <Button
                variant="outlined"
                onClick={() => setNaming(true)}
                startIcon={<FestivalOutlined />}>
                {event.originalTitle ? "Festival name" : "Festival"}
              </Button>
            )}
            {canEdit && event.source === "manual" && (
              <Button
                variant="outlined"
                onClick={() => setEditing(true)}
                startIcon={<EditOutlined />}>
                Edit details
              </Button>
            )}
          </div>
          {editing && (
            <Dialog
              open
              onClose={() => setEditing(false)}
              fullWidth
              fullScreen={phone}
              maxWidth="sm">
              <DialogTitle>Edit details</DialogTitle>
              <DialogContent>
                <ManualConcertForm
                  initial={{
                    title: event.title,
                    date: event.date,
                    endDate: event.endDate ?? undefined,
                    venueName: event.venueName,
                    city: event.city,
                    isFestival: event.isFestival,
                    artists: event.artists.map((a) => ({
                      name: a.name,
                      headliner: a.headliner,
                    })),
                    probableSetlists: [],
                  }}
                  showProbable={false}
                  submitLabel="Save"
                  onSubmit={async ({
                    sourceUrl: _s,
                    probableSetlists: _p,
                    ...d
                  }) => {
                    await concertsApi.editManual(event.key, d);
                    setEditing(false);
                    reload();
                  }}
                />
              </DialogContent>
              <DialogActions>
                <Button onClick={() => setEditing(false)}>Cancel</Button>
              </DialogActions>
            </Dialog>
          )}
          {naming && (
            <FestivalNameDialog
              event={event}
              open
              onClose={() => setNaming(false)}
              onSaved={reload}
            />
          )}
          <div className={s.detailCards}>
            <section className={s.card}>
              <h2 className={s.cardTitle}>Lineup</h2>
              <ul className={s.lineupList}>
                {event.artists.map((a) => {
                  const act = data.lineup?.find((l) => l.name === a.name);
                  const who = (
                    <>
                      <ActAvatar name={a.name} act={act} />
                      <span className={s.lineupName}>{a.name}</span>
                    </>
                  );
                  return (
                    <li key={a.name} className={s.lineupRow}>
                      {act?.artistId ? (
                        <Link
                          className={s.lineupArtist}
                          to={`/artist/${act.artistId}`}>
                          {who}
                        </Link>
                      ) : (
                        <span className={s.lineupArtist}>{who}</span>
                      )}
                      {!event.isFestival &&
                        (a.headliner ? (
                          <Chip
                            size="small"
                            variant="outlined"
                            label="Headliner"
                          />
                        ) : (
                          <span className={s.lineupRole}>Support</span>
                        ))}
                    </li>
                  );
                })}
              </ul>
              {event.info && <p className={s.note}>{event.info}</p>}
            </section>
            <section className={s.card}>
              <div className={s.cardHead}>
                <h2 className={s.cardTitle}>
                  {event.isFestival ? "Setlists" : "Setlist"}
                </h2>
                {status?.setlistfm && started && (
                  <IconButton
                    className={s.iconButton}
                    aria-label="Refresh setlist"
                    disabled={refreshing}
                    onClick={() => void refresh()}>
                    <Refresh fontSize="small" />
                  </IconButton>
                )}
              </div>
              <SetlistBlock
                event={event}
                lineup={data.lineup ?? []}
                canEdit={canEdit}
                emptyText={
                  started
                    ? undefined
                    : "The setlist shows up here after the show, once someone adds it on setlist.fm."
                }
                onHideStage={(v) => void hideStage(v)}
              />
            </section>
          </div>
        </div>
      </div>
      <ShareConcertDialog
        concert={{
          event,
          posterUrl: apiAsset(data.posterUrl),
          score: entry?.status === "completed" ? entry.score : null,
        }}
        open={sharing}
        onClose={() => setSharing(false)}
      />
      <PosterPicker
        eventKey={key}
        open={picker}
        searchEnabled={Boolean(status?.degoog)}
        onClose={() => setPicker(false)}
        onChanged={reload}
        onError={(m) => notify("error", m)}
      />
      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        aria-labelledby="remove-concert-title">
        <DialogTitle id="remove-concert-title">
          {removing?.didntGo ? "Didn't go?" : "Remove from My concerts?"}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {removing?.didntGo
              ? "Tunelore removes this concert from My concerts. Your notes for it are deleted."
              : "Your rating and notes for this concert are deleted."}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setRemoving(null)}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={removeBusy}
            onClick={() =>
              removing && void remove(removing.entry, removing.didntGo)
            }>
            Remove
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}

function TrackButton({
  eventKey,
  onTracked,
  onError,
}: {
  eventKey: string;
  onTracked: () => void;
  onError: (message: string) => void;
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
          .catch(() => onError("Could not track the concert."))
          .finally(() => setBusy(false));
      }}>
      Track concert
    </Button>
  );
}

function EntryEditor({
  entry,
  awaitingAnswer,
  onSaved,
  onDidntGo,
  onError,
}: {
  entry: ConcertEntryDto;
  /** Planned and over: ask "Did you go?" instead of the rating. */
  awaitingAnswer: boolean;
  onSaved: () => void;
  /** "Didn't go" removes the entry, so the page confirms it first. */
  onDidntGo: () => void;
  onError: (message: string) => void;
}) {
  const [answering, setAnswering] = useState(false);
  const [notes, setNotes] = useState(entry.notes);
  useEffect(() => setNotes(entry.notes), [entry.notes]);
  const save = async (patch: Parameters<typeof concertsApi.updateEntry>[1]) => {
    try {
      await concertsApi.updateEntry(entry._id, patch);
      onSaved();
    } catch {
      // Keep the typed notes: leaving the field again retries the save.
      onError(
        patch.notes !== undefined
          ? "Could not save your notes. Your text is kept; leave the field to try again."
          : "Could not save your rating.",
      );
    }
  };

  return (
    <div className={s.entry}>
      {awaitingAnswer ? (
        <div className={s.didYouGoRow}>
          <span>Did you go?</span>
          <div className={s.chips}>
            <Button
              size="small"
              variant="contained"
              disabled={answering}
              onClick={() => {
                setAnswering(true);
                void answerDidYouGo(entry._id, true)
                  .then(onSaved)
                  .catch(() => onError("Could not save your answer."))
                  .finally(() => setAnswering(false));
              }}>
              I went
            </Button>
            <Button
              size="small"
              color="inherit"
              disabled={answering}
              onClick={onDidntGo}>
              Didn't go
            </Button>
          </div>
        </div>
      ) : entry.status === "completed" ? (
        <div className={s.ratingRow}>
          <Rating
            max={5}
            precision={0.5}
            size="large"
            value={starsFromScore(entry.score)}
            onChange={(_, v) => void save({ score: scoreFromStars(v) })}
            aria-label="Rating"
          />
          {entry.score !== null && (
            <span className={s.score}>
              {entry.score}
              <span className={s.scoreOf}>/10</span>
            </span>
          )}
        </div>
      ) : entry.status === "planning" ? (
        <p className={s.note}>Rating opens after the concert.</p>
      ) : null}
      <TextField
        label="Notes"
        multiline
        minRows={3}
        value={notes}
        placeholder={
          entry.status === "planning"
            ? "Who are you going with? Where do you meet?"
            : undefined
        }
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => notes !== entry.notes && void save({ notes })}
      />
    </div>
  );
}

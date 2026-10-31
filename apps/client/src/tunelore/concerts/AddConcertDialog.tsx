import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  useMediaQuery,
} from "@mui/material";
import { isAxiosError } from "axios";
import { FormEvent, useState } from "react";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { apiAsset, concertsApi } from "../api";
import CoverPlay from "../common/CoverPlay";
import RadarEmpty from "../common/RadarEmpty";
import RadarRow from "../common/RadarRow";
import { formatEventDateTime } from "../dates";
import type { ConcertSearchDto, ConcertSearchSection } from "../types";
import { concertStart } from "./status";

import s from "./index.module.css";

interface Props {
  open: boolean;
  onClose: () => void;
  onTracked: () => void;
}

/** Search Eventim (upcoming) and setlist.fm (past) and track a concert. */
export default function AddConcertDialog({ open, onClose, onTracked }: Props) {
  const dispatch = useAppDispatch();
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [nearby, setNearby] = useState(true);
  const [result, setResult] = useState<ConcertSearchDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const phone = useMediaQuery("(max-width: 600px)");

  const run = async (nextNearby = nearby) => {
    if (!query.trim()) return;
    setLoading(true);
    try {
      const { data } = await concertsApi.search({
        query: query.trim(),
        city: city.trim() || undefined,
        nearby: nextNearby,
      });
      setResult(data);
    } catch {
      dispatch(
        alertMessage({ level: "error", message: "Search failed. Try again." }),
      );
    } finally {
      setLoading(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  const track = async (key: string) => {
    setBusy(key);
    try {
      await concertsApi.track({ key });
      setResult((r) => r && markTracked(r, key));
      onTracked();
    } catch (e) {
      const notFound = isAxiosError(e) && e.response?.status === 404;
      dispatch(
        alertMessage({
          level: "error",
          message: notFound
            ? "That show is gone. Search again."
            : "Could not track the concert.",
        }),
      );
    } finally {
      setBusy(null);
    }
  };

  const section = (
    title: string,
    data: ConcertSearchSection,
    note?: string,
  ) => (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>{title}</h3>
      {note && <p className={s.note}>{note}</p>}
      {data.error && <RadarEmpty text={data.error} />}
      {!data.error && data.hits.length === 0 && (
        <RadarEmpty text="Nothing found." />
      )}
      {data.hits.map(({ snapshot, tracked }) => (
        <RadarRow
          key={snapshot.key}
          media={
            <CoverPlay
              src={apiAsset(snapshot.posterUrl) ?? snapshot.posterUrl}
              alt=""
            />
          }
          title={snapshot.title}
          titleAttr={snapshot.title}
          lines={[
            [
              formatEventDateTime(concertStart(snapshot)),
              snapshot.city,
              snapshot.venueName,
            ]
              .filter(Boolean)
              .join(" · "),
          ]}
          actions={
            <Button
              size="small"
              variant={tracked ? "text" : "outlined"}
              disabled={tracked || busy === snapshot.key}
              onClick={() => void track(snapshot.key)}>
              {tracked ? "Tracked" : "Track"}
            </Button>
          }
        />
      ))}
      {data.hidden > 0 && (
        <p className={s.note}>{data.hidden} more outside your area.</p>
      )}
    </section>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="md"
      fullScreen={phone}>
      <DialogTitle>Add a concert</DialogTitle>
      <DialogContent>
        <form onSubmit={submit} className={s.searchForm}>
          <TextField
            autoFocus
            label="Artist or festival"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            size="small"
          />
          <TextField
            label="City (past shows)"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            size="small"
          />
          <Button
            type="submit"
            variant="contained"
            disabled={loading || !query.trim()}>
            Search
          </Button>
        </form>
        {result?.area && (
          <Chip
            className={s.areaChip}
            label={
              nearby ? `Near you (${result.area.radiusKm} km)` : "Everywhere"
            }
            onDelete={
              nearby
                ? () => {
                    setNearby(false);
                    void run(false);
                  }
                : undefined
            }
            onClick={
              nearby
                ? undefined
                : () => {
                    setNearby(true);
                    void run(true);
                  }
            }
          />
        )}
        {result && section("Upcoming", result.upcoming)}
        {result &&
          (result.pastEnabled ? (
            section("Past", result.past, "Setlists and shows from setlist.fm.")
          ) : (
            <p className={s.note}>
              Past shows need a setlist.fm API key on the server.
            </p>
          ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}

function markTracked(r: ConcertSearchDto, key: string): ConcertSearchDto {
  const mark = (sec: ConcertSearchSection) => ({
    ...sec,
    hits: sec.hits.map((h) =>
      h.snapshot.key === key ? { ...h, tracked: true } : h,
    ),
  });
  return { ...r, upcoming: mark(r.upcoming), past: mark(r.past) };
}

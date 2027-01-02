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
import { FormEvent, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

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

/** Page size of the search (server RESULTS_PER_PAGE). */
const PER_PAGE = 20;

const MIN_YEAR = 1950;
const MAX_YEAR = 2100;

type SectionName = "upcoming" | "past";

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
  const [year, setYear] = useState("");
  const [yearTouched, setYearTouched] = useState(false);
  const [nearby, setNearby] = useState(true);
  const [result, setResult] = useState<ConcertSearchDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [more, setMore] = useState<SectionName | null>(null);
  const phone = useMediaQuery("(max-width: 600px)");
  const navigate = useNavigate();
  // Each search gets a number; an answer for an older one is dropped
  const searchId = useRef(0);
  /** What the shown result was searched with; the fields may have changed since. */
  const searched = useRef<ReturnType<typeof params>>(undefined);

  const yearNumber = Number(year);
  const yearValid =
    year === "" ||
    (Number.isInteger(yearNumber) &&
      yearNumber >= MIN_YEAR &&
      yearNumber <= MAX_YEAR);
  const yearError = !yearValid && (yearTouched || year.length === 4);

  const params = (nextNearby: boolean) => ({
    query: query.trim(),
    city: city.trim() || undefined,
    year: year && yearValid ? yearNumber : undefined,
    nearby: nextNearby,
  });

  const run = async (nextNearby = nearby) => {
    if (!query.trim()) return;
    if (!yearValid) {
      setYearTouched(true);
      return;
    }
    const id = ++searchId.current;
    const search = params(nextNearby);
    setLoading(true);
    setMore(null);
    try {
      const { data } = await concertsApi.search(search);
      if (id !== searchId.current) return;
      searched.current = search;
      setResult(data);
    } catch {
      if (id !== searchId.current) return;
      dispatch(
        alertMessage({ level: "error", message: "Search failed. Try again." }),
      );
    } finally {
      if (id === searchId.current) setLoading(false);
    }
  };

  // Next page of one section, appended; the other source is not asked again.
  const loadMore = async (name: SectionName) => {
    if (!result || !searched.current) return;
    const id = searchId.current;
    setMore(name);
    try {
      const { data } = await concertsApi.search({
        ...searched.current,
        page: result[name].page + 1,
        only: name,
      });
      // A new search started meanwhile: this page belongs to the old one
      if (id !== searchId.current) return;
      setResult((r) =>
        r
          ? {
              ...r,
              [name]: {
                ...data[name],
                hits: [...r[name].hits, ...data[name].hits],
              },
            }
          : r,
      );
    } catch {
      if (id !== searchId.current) return;
      dispatch(
        alertMessage({ level: "error", message: "Search failed. Try again." }),
      );
    } finally {
      if (id === searchId.current) setMore(null);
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
    name: SectionName,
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
            formatEventDateTime(concertStart(snapshot)),
            [snapshot.venueName, snapshot.city].filter(Boolean).join(" · "),
          ]}
          lineTitles={[
            "",
            [snapshot.venueName, snapshot.city].filter(Boolean).join(" · "),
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
      {!data.error && data.page * PER_PAGE < data.total && data.page < 50 && (
        <Button
          size="small"
          className={s.showMore}
          disabled={more !== null}
          onClick={() => void loadMore(name)}>
          {more === name ? "Loading…" : "Show more"}
        </Button>
      )}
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
          <TextField
            label="Year (past shows)"
            value={year}
            onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))}
            onBlur={() => setYearTouched(true)}
            error={yearError}
            helperText={
              yearError
                ? `Use a year from ${MIN_YEAR} to ${MAX_YEAR}.`
                : undefined
            }
            size="small"
            slotProps={{ htmlInput: { inputMode: "numeric", maxLength: 4 } }}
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
        {result && section("upcoming", "Upcoming", result.upcoming)}
        {result &&
          (result.pastEnabled ? (
            section(
              "past",
              "Past",
              result.past,
              "Setlists and shows from setlist.fm, newest first. Add a year or city to find older shows.",
            )
          ) : (
            <p className={s.note}>
              Past shows aren't available on this server.
            </p>
          ))}
        <p className={s.note}>
          Not found?{" "}
          <Button
            size="small"
            onClick={() => {
              onClose();
              navigate("/concerts/new");
            }}>
            Enter by hand
          </Button>
        </p>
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

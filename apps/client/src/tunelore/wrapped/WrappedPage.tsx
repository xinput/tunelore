import { ExpandMore, IosShare, PlaylistAdd } from "@mui/icons-material";
import { Button, CircularProgress, Menu, MenuItem } from "@mui/material";
import FocusTrap from "@mui/material/Unstable_TrapFocus";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { selectUser } from "../../services/redux/modules/user/selector";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import { usePageTitle } from "../design/usePageTitle";
import type {
  TimeMachineYear,
  WrappedData,
  WrappedPlaylistDto,
} from "../types";
import { spotifyPlaylistUrl } from "../weekly";
import { exportSlide, shareOrDownload } from "./share";
import { RENDERABLE, WrappedSlide } from "./slides/slides";
import StoryPlayer, { storyTrapEnabled } from "./StoryPlayer";
import {
  closeTarget,
  defaultWrappedYear,
  parseYearParam,
  shareFileName,
  slideIndexBySlug,
  slideList,
  slideSlug,
  wrappedErrorMessage,
} from "./wrapped";

import s from "./index.module.css";

type Load =
  | { state: "loading" }
  | { state: "empty" }
  | { state: "error" }
  | { state: "ready"; data: WrappedData };

/** `/wrapped` and `/wrapped/:year`: the yearly story. */
export default function WrappedPage() {
  const { year: param } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  // The key of the entry Wrapped opened on: replace navigations (year, slide)
  // give the location a new key, so Close must decide on the first one.
  const entryKey = useRef(location.key);
  const [searchParams, setSearchParams] = useSearchParams();
  /** The `?slide=` to open on; waits for its slide, cleared on any move. */
  const pendingSlide = useRef(searchParams.get("slide"));
  const dispatch = useAppDispatch();
  const user = useSelector(selectUser);
  const [years, setYears] = useState<{ years: number[]; current: number }>();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [index, setIndex] = useState(0);
  const [sharing, setSharing] = useState(false);
  /** A slide (the musical-age quiz) is waiting for the user. */
  const [slideHold, setSlideHold] = useState(false);
  /** An image the browser refused to share without a fresh tap, by year and slide. */
  const [ready, setReady] = useState<{
    year: number;
    slug: string;
    blob: Blob;
  } | null>(null);
  /** Earlier years for the time machine; empty until loaded or on failure. */
  const [timeMachine, setTimeMachine] = useState<TimeMachineYear[]>([]);
  const [playlist, setPlaylist] = useState<WrappedPlaylistDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  /** Bumped by Retry to load again. */
  const [attempt, setAttempt] = useState(0);
  const slideRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let stale = false;
    tuneloreApi
      .wrappedYears()
      .then(({ data }) => {
        if (!stale) setYears(data);
      })
      .catch(() => {
        if (!stale) setLoad({ state: "error" });
      });
    return () => {
      stale = true;
    };
  }, [attempt]);

  const year = years
    ? parseYearParam(
        param,
        years.current,
        defaultWrappedYear(years, new Date()),
      )
    : undefined;
  usePageTitle(year ? `Wrapped ${year}` : "Wrapped");
  /** The year on screen, for answers that arrive after a switch. */
  const shownYear = useRef(year);
  shownYear.current = year;

  useEffect(() => {
    if (!year) return;
    setLoad({ state: "loading" });
    setIndex(0);
    setSlideHold(false);
    setPlaylist(null);
    setTimeMachine([]);
    // A year change makes the responses of this one stale.
    let stale = false;
    tuneloreApi
      .wrapped(year)
      .then(({ data }) => {
        if (stale) return;
        setLoad({ state: "ready", data });
        return tuneloreApi
          .wrappedTimeMachine(year)
          .then(({ data: tm }) => tm.years)
          .catch((e) => {
            console.warn(e);
            return [];
          })
          .then((list) => {
            if (!stale) setTimeMachine(list);
          });
      })
      .catch((e) => {
        if (!stale)
          setLoad({ state: e?.response?.status === 422 ? "empty" : "error" });
      });
    tuneloreApi
      .wrappedPlaylist(year)
      .then(({ data }) => {
        if (!stale) setPlaylist(data);
      })
      .catch((e) => {
        console.error(e);
        if (stale) return;
        dispatch(
          alertMessage({
            level: "error",
            message: "Could not check your Wrapped playlist",
          }),
        );
      });
    return () => {
      stale = true;
    };
  }, [year, attempt, dispatch]);

  /** Every move starts without a hold; the new slide asks for its own. */
  const changeIndex = useCallback((next: number) => {
    pendingSlide.current = null;
    setSlideHold(false);
    setIndex(next);
  }, []);

  const slides = useMemo(
    () =>
      load.state === "ready"
        ? slideList(load.data, timeMachine).filter((e) => RENDERABLE.has(e.id))
        : [],
    [load, timeMachine],
  );

  // New time-machine slides arrive late; keep the viewer on the same slide.
  const slideKey = useRef<string>(undefined);
  const count = useRef(0);
  useEffect(() => {
    const at = slides[Math.min(index, slides.length - 1)];
    if (slides.length !== count.current && slideKey.current && at) {
      const moved = slideIndexBySlug(slides, slideKey.current);
      if (moved !== -1 && moved !== index) setIndex(moved);
    }
    count.current = slides.length;
    slideKey.current = at ? slideSlug(at) : undefined;
  }, [slides, index]);

  // Open on the `?slide=` slide once it exists (time-machine slides come late).
  useEffect(() => {
    if (!pendingSlide.current) return;
    const target = slideIndexBySlug(slides, pendingSlide.current);
    if (target === -1) return;
    pendingSlide.current = null;
    setIndex(target);
  }, [slides]);

  // Keep the slide in the URL, so a reload opens on it.
  const current = slides[Math.min(index, slides.length - 1)];
  const currentSlug = current ? slideSlug(current) : undefined;
  useEffect(() => {
    if (!currentSlug || pendingSlide.current) return;
    if (searchParams.get("slide") === currentSlug) return;
    const next = new URLSearchParams(searchParams);
    next.set("slide", currentSlug);
    setSearchParams(next, { replace: true });
  }, [currentSlug, searchParams, setSearchParams]);

  const goTo = useCallback(
    (slug: string) => {
      const target = slideIndexBySlug(slides, slug);
      if (target !== -1) changeIndex(target);
    },
    [slides, changeIndex],
  );

  const close = useCallback(() => {
    const target = closeTarget(entryKey.current);
    if (target === -1) navigate(-1);
    else navigate(target);
  }, [navigate]);

  const retry = () => {
    setLoad({ state: "loading" });
    setAttempt((a) => a + 1);
  };

  if (years && year === null) {
    return <Navigate to="/wrapped" replace />;
  }

  const share = async () => {
    if (!slideRef.current || load.state !== "ready" || !current) return;
    setSharing(true);
    try {
      const blob =
        ready?.year === load.data.year && ready.slug === slideSlug(current)
          ? ready.blob
          : await exportSlide(slideRef.current);
      const result = await shareOrDownload(
        blob,
        shareFileName(load.data.year, index + 1, current),
        `My ${load.data.year} on Tunelore`,
      );
      setReady(
        result === "blocked"
          ? { year: load.data.year, slug: slideSlug(current), blob }
          : null,
      );
      if (result === "blocked") {
        dispatch(
          alertMessage({
            level: "info",
            message: "Image ready. Tap Share again to send it.",
          }),
        );
      } else if (result === "downloaded") {
        dispatch(alertMessage({ level: "success", message: "Image saved" }));
      }
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({ level: "error", message: "Could not create the image" }),
      );
    } finally {
      setSharing(false);
    }
  };

  const savePlaylist = async () => {
    if (!year) return;
    setSaving(true);
    try {
      const { data } = await tuneloreApi.saveWrappedPlaylist(year);
      if (shownYear.current === year) setPlaylist(data);
      dispatch(
        alertMessage({
          level: "success",
          message: `Playlist updated · ${data.lastTrackCount} tracks`,
        }),
      );
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({ level: "error", message: wrappedErrorMessage(e) }),
      );
    } finally {
      setSaving(false);
    }
  };

  const yearMenu = years && year && (
    <>
      <button
        ref={chipRef}
        type="button"
        className={s.yearChip}
        aria-haspopup="menu"
        aria-label={`Year ${year}, choose another year`}
        onClick={(e) => setMenu(e.currentTarget)}>
        {year}
        <ExpandMore fontSize="small" />
      </button>
      <Menu
        anchorEl={menu}
        open={Boolean(menu)}
        onClose={() => setMenu(null)}
        sx={{ zIndex: 1500 }}>
        {(years.years.length ? years.years : [years.current]).map((y) => (
          <MenuItem
            key={y}
            selected={y === year}
            onClick={() => {
              setMenu(null);
              pendingSlide.current = null;
              navigate(`/wrapped/${y}`, { replace: true });
            }}>
            {y}
            {y === years.current ? " (so far)" : ""}
          </MenuItem>
        ))}
      </Menu>
    </>
  );

  if (load.state !== "ready" || !current) {
    const otherYears =
      years !== undefined &&
      (years.years.length ? years.years : [years.current]).some(
        (y) => y !== year,
      );
    return (
      <FocusTrap open isEnabled={storyTrapEnabled}>
        <div
          className={s.overlay}
          role="dialog"
          aria-modal="true"
          aria-label={year ? `Wrapped ${year}` : "Wrapped"}
          tabIndex={-1}>
          <div className={s.top}>
            <div>{yearMenu}</div>
            <Button onClick={close}>Close</Button>
          </div>
          <div
            className={s.state}
            role={load.state === "loading" ? "status" : undefined}>
            {load.state === "loading" && (
              <>
                <CircularProgress className={s.spinner} color="inherit" />
                <p>Loading your year…</p>
              </>
            )}
            {load.state === "empty" && (
              <>
                <h1 className={s.stateTitle}>No plays recorded in {year}</h1>
                {otherYears && (
                  <>
                    <p>Pick another year to see its story.</p>
                    <Button
                      variant="outlined"
                      onClick={() => setMenu(chipRef.current)}>
                      Choose another year
                    </Button>
                  </>
                )}
              </>
            )}
            {load.state === "error" && (
              <>
                <h1 className={s.stateTitle}>Could not load your Wrapped</h1>
                <Button variant="contained" onClick={retry}>
                  Retry
                </Button>
              </>
            )}
          </div>
        </div>
      </FocusTrap>
    );
  }

  return (
    <StoryPlayer
      count={slides.length}
      index={index}
      onIndex={changeIndex}
      hold={sharing || slideHold}
      onClose={close}
      topLeft={yearMenu}
      footer={
        <>
          <Button
            variant="contained"
            startIcon={<IosShare />}
            disabled={sharing}
            onClick={() => void share()}>
            Share
          </Button>
          <Button
            variant="outlined"
            startIcon={<PlaylistAdd />}
            disabled={saving}
            onClick={() => void savePlaylist()}>
            {playlist?.playlistId ? "Update playlist" : "Save playlist"}
          </Button>
          {playlist?.playlistId && (
            <Button
              href={spotifyPlaylistUrl(playlist.playlistId)}
              target="_blank"
              rel="noreferrer">
              Open in Spotify
            </Button>
          )}
        </>
      }>
      <WrappedSlide
        key={slideSlug(current)}
        id={current.id}
        n={current.n}
        data={load.data}
        username={user?.username ?? ""}
        exporting={sharing}
        onHold={setSlideHold}
        timeMachine={timeMachine}
        goTo={goTo}
        ref={slideRef}
      />
    </StoryPlayer>
  );
}

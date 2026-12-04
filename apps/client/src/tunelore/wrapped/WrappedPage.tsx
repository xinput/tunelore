import { ExpandMore, IosShare, PlaylistAdd } from "@mui/icons-material";
import { Button, Menu, MenuItem } from "@mui/material";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { selectUser } from "../../services/redux/modules/user/selector";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import type { WrappedData, WrappedPlaylistDto } from "../types";
import { spotifyPlaylistUrl } from "../weekly";
import { exportSlide, shareOrDownload } from "./share";
import { RENDERABLE, WrappedSlide } from "./slides/slides";
import StoryPlayer from "./StoryPlayer";
import {
  closeTarget,
  parseYearParam,
  shareFileName,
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
  const dispatch = useAppDispatch();
  const user = useSelector(selectUser);
  const [years, setYears] = useState<{ years: number[]; current: number }>();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [index, setIndex] = useState(0);
  const [sharing, setSharing] = useState(false);
  /** A slide (the musical-age quiz) is waiting for the user. */
  const [slideHold, setSlideHold] = useState(false);
  /** An image the browser refused to share without a fresh tap. */
  const [ready, setReady] = useState<{ index: number; blob: Blob } | null>(
    null,
  );
  const [playlist, setPlaylist] = useState<WrappedPlaylistDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const slideRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    tuneloreApi
      .wrappedYears()
      .then(({ data }) => setYears(data))
      .catch(() => setLoad({ state: "error" }));
  }, []);

  const year = years ? parseYearParam(param, years.current) : undefined;

  useEffect(() => {
    if (!year) return;
    setLoad({ state: "loading" });
    setIndex(0);
    setSlideHold(false);
    setPlaylist(null);
    tuneloreApi
      .wrapped(year)
      .then(({ data }) => setLoad({ state: "ready", data }))
      .catch((e) =>
        setLoad({ state: e?.response?.status === 422 ? "empty" : "error" }),
      );
    tuneloreApi
      .wrappedPlaylist(year)
      .then(({ data }) => setPlaylist(data))
      .catch(console.error);
  }, [year]);

  /** Every move starts without a hold; the new slide asks for its own. */
  const changeIndex = useCallback((next: number) => {
    setSlideHold(false);
    setIndex(next);
  }, []);

  const close = useCallback(() => {
    const target = closeTarget(location.key);
    if (target === -1) navigate(-1);
    else navigate(target);
  }, [navigate, location.key]);

  if (years && year === null) {
    return <Navigate to="/wrapped" replace />;
  }

  const slides =
    load.state === "ready"
      ? slideList(load.data, []).filter((e) => RENDERABLE.has(e.id))
      : [];
  const current = slides[Math.min(index, slides.length - 1)];

  const share = async () => {
    if (!slideRef.current || load.state !== "ready" || !current) return;
    setSharing(true);
    try {
      const blob =
        ready?.index === index
          ? ready.blob
          : await exportSlide(slideRef.current);
      const result = await shareOrDownload(
        blob,
        shareFileName(load.data.year, index + 1, current),
        `My ${load.data.year} on Tunelore`,
      );
      setReady(result === "blocked" ? { index, blob } : null);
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
      setPlaylist(data);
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
    return (
      <div className={s.overlay} role="dialog" aria-modal="true">
        <div className={s.top}>
          <div>{yearMenu}</div>
          <Button onClick={close}>Close</Button>
        </div>
        <div className={s.state}>
          {load.state === "loading" && <p>Loading your year…</p>}
          {load.state === "empty" && (
            <h1 className={s.stateTitle}>No plays recorded in {year}</h1>
          )}
          {load.state === "error" && (
            <h1 className={s.stateTitle}>Could not load your Wrapped</h1>
          )}
        </div>
      </div>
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
        timeMachine={[]}
        ref={slideRef}
      />
    </StoryPlayer>
  );
}

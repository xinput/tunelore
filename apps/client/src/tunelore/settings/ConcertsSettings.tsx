import { Button, FormControlLabel, Switch, TextField } from "@mui/material";
import { isAxiosError } from "axios";
import { useEffect, useState } from "react";

import Masonry from "../../components/Masonry";
import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { concertsApi, tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import { bookmarkletHref } from "../concerts/concertArchives";

import s from "./index.module.css";

/** Settings → Concerts: setlist.fm attended import and the Concert Archives bookmarklet. */
export default function ConcertsSettings() {
  const dispatch = useAppDispatch();
  const { data: settings, reload } = useTuneloreFeed(tuneloreApi.settings);
  const { data: status } = useTuneloreFeed(concertsApi.status);
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const concerts = settings?.settings.concerts;
  useEffect(
    () => setUsername(concerts?.setlistfmUsername ?? ""),
    [concerts?.setlistfmUsername],
  );

  const fail = (e: unknown, fallback: string) => {
    const msg = isAxiosError(e)
      ? (e.response?.data as { error?: string } | undefined)?.error
      : undefined;
    dispatch(alertMessage({ level: "error", message: msg ?? fallback }));
  };

  const importAttended = async () => {
    setBusy(true);
    try {
      await tuneloreApi.updateSettings({
        concerts: { setlistfmUsername: username.trim() || null },
      });
      const { data } = await concertsApi.importSetlistfm(username.trim());
      dispatch(
        alertMessage({
          level: data.warnings.length > 0 ? "info" : "success",
          message: `Imported ${data.imported} concerts, skipped ${data.skipped}.${data.warnings[0] ? ` ${data.warnings[0]}` : ""}`,
        }),
      );
      reload();
    } catch (e) {
      fail(e, "The setlist.fm import failed.");
    } finally {
      setBusy(false);
    }
  };

  const setAuto = async (on: boolean) => {
    try {
      await tuneloreApi.updateSettings({
        concerts: {
          setlistfmAuto: on,
          setlistfmUsername: username.trim() || null,
        },
      });
      reload();
    } catch (e) {
      fail(e, "Could not save.");
    }
  };

  return (
    <Masonry>
      <TitleCard title="setlist.fm">
        {status && !status.setlistfm ? (
          <Text size="normal">
            Set SETLISTFM_API_KEY on the server to import concerts from
            setlist.fm.
          </Text>
        ) : (
          <div className={s.stack}>
            <Text size="normal">
              Import every concert you marked as "I was there" on setlist.fm.
            </Text>
            <TextField
              size="small"
              label="setlist.fm username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <FormControlLabel
              control={
                <Switch
                  checked={Boolean(concerts?.setlistfmAuto)}
                  disabled={!username.trim()}
                  onChange={(e) => void setAuto(e.target.checked)}
                />
              }
              label="Import new ones every night"
            />
            <Button
              variant="contained"
              disabled={busy || !username.trim()}
              onClick={() => void importAttended()}>
              Import attended
            </Button>
            {concerts?.setlistfmLastImportAt && (
              <Text size="normal" greyed>
                Last import:{" "}
                {new Date(concerts.setlistfmLastImportAt).toLocaleString()}
              </Text>
            )}
          </div>
        )}
      </TitleCard>
      <TitleCard title="Concert Archives bookmarklet">
        <div className={s.stack}>
          <Text size="normal">
            Drag this link to your bookmarks bar, then click it on a
            concertarchives.org concert page. It opens the concert here, filled
            in, with setlist.fm's closest setlists.
          </Text>
          <a
            // React blocks javascript: URLs in href, so it is set directly
            ref={(el) =>
              el?.setAttribute("href", bookmarkletHref(window.location.origin))
            }
            onClick={(e) => e.preventDefault()}>
            Tunelore: add concert
          </a>
        </div>
      </TitleCard>
    </Masonry>
  );
}

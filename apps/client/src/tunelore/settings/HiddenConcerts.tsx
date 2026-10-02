import { Button } from "@mui/material";
import { useState } from "react";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import SettingLine from "../../scenes/Settings/SettingLine";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import { formatEventDateTime } from "../dates";
import type { HiddenEvent } from "../types";

import s from "./index.module.css";

/** Concerts the user marked as "not this artist", with a way to bring them back. */
export default function HiddenConcerts() {
  const dispatch = useAppDispatch();
  const { data, error, reload } = useTuneloreFeed(tuneloreApi.hiddenEvents);
  const [busy, setBusy] = useState(false);

  const restore = async (items: HiddenEvent[]) => {
    setBusy(true);
    try {
      const ids = items.map((h) => h.eventId);
      // The API accepts at most 100 ids per call
      for (let i = 0; i < ids.length; i += 100) {
        await tuneloreApi.unhideEvents(ids.slice(i, i + 100));
      }
      reload();
    } catch {
      dispatch(
        alertMessage({ level: "error", message: "Could not restore concerts" }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <TitleCard title="Hidden concerts">
      {error && <Text size="normal">Could not load hidden concerts.</Text>}
      {data && data.length === 0 && (
        <Text size="normal" greyed>
          No hidden concerts. Use "Not this artist" in a concert's details to
          hide wrong matches.
        </Text>
      )}
      {data?.map((h) => (
        <SettingLine
          key={h.eventId}
          left={
            <span className={s.label}>
              {h.artistName}
              <Text size="small" greyed className={s.help}>
                {[h.eventName, formatEventDateTime(h.datetime)]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </span>
          }
          right={
            <Button
              size="small"
              disabled={busy}
              aria-label={`Restore ${h.eventName || h.artistName}`}
              onClick={() => void restore([h])}>
              Restore
            </Button>
          }
        />
      ))}
      {data && data.length > 1 && (
        <SettingLine
          left=""
          right={
            <Button
              size="small"
              disabled={busy}
              onClick={() => void restore(data)}>
              Restore all
            </Button>
          }
        />
      )}
    </TitleCard>
  );
}

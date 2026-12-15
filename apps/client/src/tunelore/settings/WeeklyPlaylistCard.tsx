import { Button, MenuItem, Select, Switch } from "@mui/material";
import { isAxiosError } from "axios";
import { useState } from "react";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import SettingLine from "../../scenes/Settings/SettingLine";
import { DateFormatter } from "../../services/date";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import type { TuneloreFeed } from "../common/useTuneloreFeed";
import type { SettingsPatch, UntrackedArtist, WeeklySettings } from "../types";
import { spotifyPlaylistUrl, weeklyCapsError } from "../weekly";
import NumberField from "./NumberField";
import RecommendedSheet from "./RecommendedSheet";

import s from "./index.module.css";

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

type WeeklyNumber = "total" | "releasesCap" | "topCap";

interface WeeklyPlaylistCardProps {
  settings: WeeklySettings;
  save: (patch: SettingsPatch) => Promise<boolean>;
  ignored: TuneloreFeed<UntrackedArtist[]>;
}

export default function WeeklyPlaylistCard({
  settings,
  save,
  ignored,
}: WeeklyPlaylistCardProps) {
  const dispatch = useAppDispatch();
  const [capsError, setCapsError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const recommended = settings.lastRecommended ?? [];

  const saveNumber =
    (field: WeeklyNumber) =>
    async (v: number | null): Promise<boolean> => {
      if (v === null || Number.isNaN(v)) {
        dispatch(alertMessage({ level: "error", message: "Invalid value" }));
        return false;
      }
      const error = weeklyCapsError({ ...settings, [field]: v });
      setCapsError(error);
      if (error) {
        return false;
      }
      return save({ weekly: { [field]: v } });
    };

  const rebuild = async () => {
    setBuilding(true);
    try {
      await tuneloreApi.buildWeekly();
      dispatch(
        alertMessage({
          level: "info",
          message: "Rebuilding the weekly playlist",
        }),
      );
    } catch (e) {
      if (isAxiosError(e) && e.response?.status === 409) {
        dispatch(
          alertMessage({
            level: "info",
            message: "The weekly playlist is already being rebuilt.",
          }),
        );
        return;
      }
      console.error(e);
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not rebuild the weekly playlist",
        }),
      );
    } finally {
      setBuilding(false);
    }
  };

  const lastBuilt = settings.lastBuiltAt
    ? new Date(settings.lastBuiltAt)
    : null;

  return (
    <TitleCard title="Weekly playlist">
      <SettingLine
        left={
          <span className={s.label}>
            Build a weekly playlist
            <Text size="small" greyed className={s.help}>
              New releases, your weekly top and recommendations.
            </Text>
          </span>
        }
        right={
          <Switch
            checked={settings.enabled}
            onChange={(_, checked) => {
              void save({ weekly: { enabled: checked } });
            }}
          />
        }
      />
      <SettingLine
        left="Total tracks"
        right={
          <NumberField
            label="Tracks"
            value={settings.total}
            onCommit={saveNumber("total")}
          />
        }
      />
      <SettingLine
        left="New releases, at most"
        right={
          <NumberField
            label="Tracks"
            value={settings.releasesCap}
            onCommit={saveNumber("releasesCap")}
          />
        }
      />
      <SettingLine
        left="Weekly top, at most"
        right={
          <NumberField
            label="Tracks"
            value={settings.topCap}
            onCommit={saveNumber("topCap")}
          />
        }
      />
      {capsError && (
        <Text size="small" className={s.help}>
          {capsError}
        </Text>
      )}
      <SettingLine
        left="Update on"
        right={
          <div>
            <Select
              size="small"
              value={settings.day}
              onChange={(e) => {
                void save({ weekly: { day: Number(e.target.value) } });
              }}>
              {DAYS.map((name, day) => (
                <MenuItem key={name} value={day}>
                  {name}
                </MenuItem>
              ))}
            </Select>{" "}
            <Select
              size="small"
              value={settings.hour}
              onChange={(e) => {
                void save({ weekly: { hour: Number(e.target.value) } });
              }}>
              {HOURS.map((h) => (
                <MenuItem key={h} value={h}>
                  {`${String(h).padStart(2, "0")}:00`}
                </MenuItem>
              ))}
            </Select>
          </div>
        }
      />
      <SettingLine
        left={
          lastBuilt
            ? `Last built ${DateFormatter.toWeekdayDayMonthTime(lastBuilt, false)}`
            : "Not built yet"
        }
        right={
          <div>
            {settings.playlistId && (
              <Button
                href={spotifyPlaylistUrl(settings.playlistId)}
                target="_blank"
                rel="noreferrer">
                Open in Spotify
              </Button>
            )}
            <Button disabled={building} onClick={() => void rebuild()}>
              Rebuild now
            </Button>
          </div>
        }
      />
      {recommended.length > 0 && (
        <SettingLine
          left={
            <span className={s.label}>
              Recommended last build
              <Text size="small" greyed className={s.help}>
                {`${recommended.length} artists · ignore the ones you do not want`}
              </Text>
            </span>
          }
          right={<Button onClick={() => setSheetOpen(true)}>Show</Button>}
        />
      )}
      <RecommendedSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        list={recommended}
        ignored={ignored}
      />
    </TitleCard>
  );
}

import {
  Button,
  MenuItem,
  Select,
  Switch,
  TextField,
  CircularProgress,
} from "@mui/material";
import { INTERVAL_HOURS } from "@tunelore/shared";
import axios from "axios";
import { useEffect, useState } from "react";

import Masonry from "../../components/Masonry";
import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import SettingLine from "../../scenes/Settings/SettingLine";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { getSpotifyLogUrl } from "../../services/tools";
import { tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import {
  currentPushState,
  disablePush,
  enablePush,
  isIos,
  pushSupport,
} from "../push";
import { recordPushDecision } from "../pushRecheck";
import type { IntervalHours, SettingsPatch, SettingsResponse } from "../types";
import HiddenConcerts from "./HiddenConcerts";
import LinkBrowserSetting from "./LinkBrowserSetting";
import NumberField from "./NumberField";
import UntrackedArtists from "./UntrackedArtists";
import WeeklyPlaylistCard from "./WeeklyPlaylistCard";

import s from "./index.module.css";

const INTERVALS: { value: IntervalHours; label: string }[] = INTERVAL_HOURS.map(
  (h) => ({ value: h, label: h === 168 ? "1 week" : `${h} hours` }),
);

const IOS_HINT =
  'On iPhone, push works only after "Add to Home Screen" (iOS 16.4 or later).';

interface TextSettingProps {
  label: string;
  value: string | null;
  onCommit: (value: string | null) => Promise<boolean>;
}

function TextSetting({ label, value, onCommit }: TextSettingProps) {
  const [draft, setDraft] = useState(value ?? "");

  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);

  const commit = async () => {
    const next = draft.trim() === "" ? null : draft.trim();
    if (next === value) {
      setDraft(value ?? "");
      return;
    }
    if (!(await onCommit(next))) setDraft(value ?? "");
  };

  return (
    <TextField
      size="small"
      label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        commit().catch(console.error);
      }}
    />
  );
}

export default function RadarSettings() {
  const dispatch = useAppDispatch();
  const { data, error, reload } = useTuneloreFeed(tuneloreApi.settings);
  const ignored = useTuneloreFeed(tuneloreApi.untrackedArtists);
  const [resp, setResp] = useState<SettingsResponse | null>(null);
  const [pushOn, setPushOn] = useState(false);
  const [pushDenied, setPushDenied] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const support = pushSupport();

  useEffect(() => {
    if (data) setResp(data);
  }, [data]);

  useEffect(() => {
    currentPushState()
      .then((state) => setPushOn(state === "on"))
      .catch(console.error);
    if (typeof Notification !== "undefined") {
      setPushDenied(Notification.permission === "denied");
    }
  }, []);

  if (error) {
    return (
      <TitleCard title="Radar">
        <Text size="normal">Could not load Radar settings.</Text>
        <Button onClick={reload}>Retry</Button>
      </TitleCard>
    );
  }
  if (!resp) return <CircularProgress />;

  const { settings, followScopeMissing } = resp;

  const save = async (patch: SettingsPatch): Promise<boolean> => {
    try {
      const { data: next } = await tuneloreApi.updateSettings(patch);
      setResp(next);
      return true;
    } catch (e) {
      const invalid = axios.isAxiosError(e) && e.response?.status === 400;
      const code = axios.isAxiosError(e) ? e.response?.data?.code : undefined;
      dispatch(
        alertMessage({
          level: "error",
          message:
            code === "NTFY_URL_NOT_PUBLIC"
              ? "Only an admin can use an ntfy server on a private network"
              : invalid
                ? "Invalid value"
                : "Could not save settings",
        }),
      );
      return false;
    }
  };

  const saveNumber =
    (apply: (v: number | null) => SettingsPatch) =>
    async (v: number | null): Promise<boolean> => {
      if (v !== null && Number.isNaN(v)) {
        dispatch(alertMessage({ level: "error", message: "Invalid value" }));
        return false;
      }
      return save(apply(v));
    };

  /**
   * Records this device's intent, so the startup check honours it.
   *
   * Its own failure is reported separately: push itself has already been turned
   * on or off by this point, so "Could not change push notifications" would be
   * plain wrong. What is lost is only the memory of the choice, which means the
   * startup check may revisit it.
   */
  const recordDecision = async (decision: "enabled" | "declined") => {
    if ((await recordPushDecision(decision)) === "failed") {
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not save this choice for this device",
        }),
      );
    }
  };

  const togglePush = async (checked: boolean) => {
    setPushBusy(true);
    try {
      if (checked) {
        const result = await enablePush();
        setPushOn(result === "enabled");
        setPushDenied(result === "denied");
        if (result === "enabled") await recordDecision("enabled");
        if (result === "dismissed") {
          dispatch(
            alertMessage({
              level: "info",
              message: "Notifications were not enabled",
            }),
          );
        }
      } else {
        await disablePush();
        setPushOn(false);
        // disablePush() leaves Notification.permission at "granted", so
        // without this row the startup check would read the opt-out as damage
        // and silently turn push back on.
        await recordDecision("declined");
      }
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not change push notifications",
        }),
      );
    } finally {
      setPushBusy(false);
    }
  };

  const sendTest = async () => {
    try {
      const { data: result } = await tuneloreApi.testNotification();
      const { push, ntfy } = result;
      dispatch(
        alertMessage({
          level: "info",
          message: `Sent to ${push} device(s)${ntfy ? " and ntfy" : ""}`,
        }),
      );
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not send test notification",
        }),
      );
    }
  };

  const sync = async () => {
    try {
      await tuneloreApi.sync();
      dispatch(
        alertMessage({
          level: "info",
          message: "Sync started. New items appear in a few minutes.",
        }),
      );
    } catch (e) {
      if (axios.isAxiosError(e) && e.response?.status === 409) {
        dispatch(
          alertMessage({
            level: "info",
            message: "A sync is already running.",
          }),
        );
        return;
      }
      console.error(e);
      dispatch(
        alertMessage({ level: "error", message: "Could not start sync" }),
      );
    }
  };

  const fillMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not read your location",
        }),
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const round = (n: number) => Math.round(n * 10000) / 10000;
        void save({
          events: {
            lat: round(pos.coords.latitude),
            lon: round(pos.coords.longitude),
          },
        });
      },
      () =>
        dispatch(
          alertMessage({
            level: "error",
            message: "Could not read your location",
          }),
        ),
    );
  };

  const pushDisabled =
    support !== "supported" || pushBusy || (pushDenied && !pushOn);
  let pushHelp: string | null = null;
  if (support === "unsupported") pushHelp = "Not supported on this browser";
  else if (support === "ios-needs-home-screen") pushHelp = IOS_HINT;
  else if (pushDenied) {
    pushHelp = "Notifications are blocked in the browser settings";
  }

  return (
    <Masonry>
      {followScopeMissing && (
        <TitleCard title="Permission needed">
          <Text size="normal">
            Tunelore needs permission to read the artists you follow. Log in
            again to grant it.
          </Text>
          <Button variant="contained" href={getSpotifyLogUrl()}>
            Log in again
          </Button>
        </TitleCard>
      )}
      <TitleCard title="Alert scope">
        <SettingLine
          left="Play threshold"
          right={
            <NumberField
              label="Plays"
              value={settings.scope.playThreshold}
              onCommit={saveNumber((v) => ({
                scope: { playThreshold: v as number },
              }))}
            />
          }
        />
        <SettingLine
          left="Window in days"
          right={
            <NumberField
              label="Days"
              value={settings.scope.windowDays}
              onCommit={saveNumber((v) => ({
                scope: { windowDays: v as number },
              }))}
            />
          }
        />
        <SettingLine
          left="Release check interval"
          right={
            <Select
              size="small"
              value={settings.releases.intervalHours}
              onChange={(e) => {
                void save({
                  releases: { intervalHours: e.target.value as IntervalHours },
                });
              }}>
              {INTERVALS.map((i) => (
                <MenuItem key={i.value} value={i.value}>
                  {i.label}
                </MenuItem>
              ))}
            </Select>
          }
        />
        <SettingLine
          left="Check for new releases and concerts"
          right={<Button onClick={() => void sync()}>Sync now</Button>}
        />
      </TitleCard>
      <WeeklyPlaylistCard
        settings={settings.weekly}
        save={save}
        ignored={ignored}
      />
      <TitleCard title="Notifications">
        <SettingLine
          left="New releases"
          right={
            <Switch
              checked={settings.notify.releases}
              onChange={(_, checked) => {
                void save({ notify: { releases: checked } });
              }}
            />
          }
        />
        <SettingLine
          left="Concerts"
          right={
            <Switch
              checked={settings.notify.events}
              onChange={(_, checked) => {
                void save({ notify: { events: checked } });
              }}
            />
          }
        />
        <SettingLine
          left="ntfy URL"
          right={
            <TextSetting
              label="URL"
              value={settings.ntfy.url}
              onCommit={(v) => save({ ntfy: { url: v } })}
            />
          }
        />
        <SettingLine
          left="ntfy topic"
          right={
            <TextSetting
              label="Topic"
              value={settings.ntfy.topic}
              onCommit={(v) => save({ ntfy: { topic: v } })}
            />
          }
        />
        <SettingLine
          left={
            <span className={s.label}>
              Enable push on this device
              {pushHelp && (
                <Text size="small" greyed className={s.help}>
                  {pushHelp}
                </Text>
              )}
              {support === "supported" && isIos() && (
                <Text size="small" greyed className={s.help}>
                  {IOS_HINT}
                </Text>
              )}
            </span>
          }
          right={
            <Switch
              checked={pushOn}
              disabled={pushDisabled}
              onChange={(_, checked) => {
                void togglePush(checked);
              }}
            />
          }
        />
        <SettingLine
          left="Send test notification"
          right={
            <Button onClick={() => void sendTest()}>
              Send test notification
            </Button>
          }
        />
      </TitleCard>
      <TitleCard title="Concerts">
        <SettingLine
          left="Latitude"
          right={
            <NumberField
              label="Latitude"
              nullable
              value={settings.events.lat}
              onCommit={saveNumber((v) => ({ events: { lat: v } }))}
            />
          }
        />
        <SettingLine
          left="Longitude"
          right={
            <NumberField
              label="Longitude"
              nullable
              value={settings.events.lon}
              onCommit={saveNumber((v) => ({ events: { lon: v } }))}
            />
          }
        />
        <SettingLine
          left="Location"
          right={<Button onClick={fillMyLocation}>Use my location</Button>}
        />
        <SettingLine
          left="Radius in km"
          right={
            <NumberField
              label="km"
              value={settings.events.radiusKm}
              onCommit={saveNumber((v) => ({
                events: { radiusKm: v as number },
              }))}
            />
          }
        />
        <SettingLine
          left="Concert check interval"
          right={
            <Select
              size="small"
              value={settings.events.intervalHours}
              onChange={(e) => {
                void save({
                  events: { intervalHours: e.target.value as IntervalHours },
                });
              }}>
              {INTERVALS.map((i) => (
                <MenuItem key={i.value} value={i.value}>
                  {i.label}
                </MenuItem>
              ))}
            </Select>
          }
        />
        <SettingLine
          left={
            <span className={s.label}>
              Fallback providers
              <Text size="small" greyed className={s.help}>
                Ticketmaster and JamBase are used only when Eventim fails.
              </Text>
            </span>
          }
          right={
            <Switch
              checked={settings.events.fallbackProviders}
              onChange={(_, checked) => {
                void save({ events: { fallbackProviders: checked } });
              }}
            />
          }
        />
      </TitleCard>
      <LinkBrowserSetting />
      <HiddenConcerts />
      <UntrackedArtists feed={ignored} />
    </Masonry>
  );
}

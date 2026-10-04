import { MenuItem, Select } from "@mui/material";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import SettingLine from "../../scenes/Settings/SettingLine";
import {
  LINK_BROWSERS,
  setLinkBrowser,
  useLinkBrowser,
  type LinkBrowser,
} from "../links";

import s from "./index.module.css";

/** Which browser opens ticket and event links in the installed iOS app. */
export default function LinkBrowserSetting() {
  const browser = useLinkBrowser();
  return (
    <TitleCard title="Links">
      <SettingLine
        left={
          <span className={s.label}>
            Open ticket links in
            <Text size="small" greyed className={s.help}>
              Only for Tunelore installed on an iPhone or iPad home screen.
              Saved on this device. The browser must be installed.
            </Text>
          </span>
        }
        right={
          <Select
            size="small"
            value={browser}
            onChange={(e) => setLinkBrowser(e.target.value as LinkBrowser)}>
            {LINK_BROWSERS.map((b) => (
              <MenuItem key={b.value} value={b.value}>
                {b.label}
              </MenuItem>
            ))}
          </Select>
        }
      />
    </TitleCard>
  );
}

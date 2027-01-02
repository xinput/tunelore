import { Button } from "@mui/material";

import TitleCard from "../../../components/TitleCard";
import { getSpotifyLogUrl } from "../../../services/tools";
import SettingLine from "../SettingLine";

export default function RelogToSpotify() {
  return (
    <TitleCard title="Spotify login">
      <SettingLine
        left="Renew the Spotify login"
        right={<Button href={getSpotifyLogUrl()}>Log in again</Button>}
      />
    </TitleCard>
  );
}

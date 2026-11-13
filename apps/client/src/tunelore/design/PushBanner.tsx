import { Button } from "@mui/material";

import Text from "../../components/Text";

import s from "./PushBanner.module.css";

interface PushBannerProps {
  show: boolean;
  onTurnOn: () => void;
  onNotNow: () => void;
}

/**
 * Offered on startup when this device's push permission was reset. Turning it
 * on needs a click: the browser only shows the permission prompt from a user
 * gesture.
 */
export default function PushBanner({
  show,
  onTurnOn,
  onNotNow,
}: PushBannerProps) {
  if (!show) return null;
  return (
    <div className={s.banner}>
      <Text size="normal">Push notifications are off on this device.</Text>
      <div className={s.actions}>
        <Button variant="contained" size="small" onClick={onTurnOn}>
          Turn on
        </Button>
        <Button variant="text" size="small" onClick={onNotNow}>
          Not now
        </Button>
      </div>
    </div>
  );
}

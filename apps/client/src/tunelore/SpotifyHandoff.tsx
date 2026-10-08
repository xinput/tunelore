import { OpenInNew } from "@mui/icons-material";
import { Button, Stack } from "@mui/material";
import { useSearchParams } from "react-router-dom";

import Dialog from "../components/Dialog";
import { readHandoff } from "./handoff";

/** Asks for the tap that opens a notified release in the Spotify app. */
export default function SpotifyHandoff() {
  const [params, setParams] = useSearchParams();
  const handoff = readHandoff(params);

  const close = () => {
    const next = new URLSearchParams(params);
    next.delete("spotify");
    next.delete("title");
    setParams(next, { replace: true });
  };

  return (
    <Dialog
      open={handoff !== null}
      onClose={close}
      title={handoff?.title ?? ""}
      maxWidth="xs"
      fullWidth>
      <Stack
        direction="row"
        spacing={1}
        sx={{ justifyContent: "flex-end" }}>
        <Button onClick={close}>Close</Button>
        <Button
          variant="contained"
          component="a"
          href={handoff?.url}
          target="_blank"
          rel="noreferrer"
          startIcon={<OpenInNew />}
          onClick={close}>
          Open in Spotify
        </Button>
      </Stack>
    </Dialog>
  );
}

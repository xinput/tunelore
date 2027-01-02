import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from "@mui/material";
import { useState } from "react";
import { CopyToClipboard } from "react-copy-to-clipboard";
import { useSelector } from "react-redux";

import Text from "../../../components/Text";
import TitleCard from "../../../components/TitleCard";
import { alertMessage } from "../../../services/redux/modules/message/reducer";
import { selectUser } from "../../../services/redux/modules/user/selector";
import {
  deletePublicToken,
  generateNewPublicToken,
} from "../../../services/redux/modules/user/thunk";
import { useAppDispatch } from "../../../services/redux/tools";
import SettingLine from "../SettingLine";

import s from "./index.module.css";

export default function PublicToken() {
  const dispatch = useAppDispatch();
  const user = useSelector(selectUser);
  const location = window.location.origin;
  /** What is waiting for a confirmation: both break the links already shared. */
  const [confirming, setConfirming] = useState<"regenerate" | "delete" | null>(
    null,
  );

  const generate = () => {
    dispatch(generateNewPublicToken());
  };

  const deleteToken = () => {
    dispatch(deletePublicToken());
  };

  const onCopy = () => {
    dispatch(
      alertMessage({
        level: "info",
        message: "Public url copied to clipboard",
      }),
    );
  };

  if (!user) {
    return null;
  }

  const link = `${location}/?token=${user.publicToken}`;

  return (
    <TitleCard title="Public token">
      <Text element="div" className={s.disclaimer} size="normal">
        The generated url will allow anyone with it to view your stats
        indefinitely. The user won&apos;t be able to execute any action that
        modifies your account. Regenerating it will cause the older link to be
        deprecated instantly. You can also share the page you&apos;re currently
        viewing using the <code>Share this page</code> button on the side.
      </Text>
      <SettingLine
        left="Your public token"
        right={
          user.publicToken ? (
            <CopyToClipboard text={link} onCopy={onCopy}>
              <button
                type="button"
                className={s.link}
                aria-label="Copy the public url">
                <Text size="normal">{link}</Text>
              </button>
            </CopyToClipboard>
          ) : (
            "No token generated"
          )
        }
      />
      <SettingLine
        left="Regenerate"
        right={
          <div className={s.row}>
            <Button
              onClick={() =>
                user.publicToken ? setConfirming("regenerate") : generate()
              }>
              Generate
            </Button>
            <Button
              disabled={!user.publicToken}
              onClick={() => setConfirming("delete")}>
              Delete Token
            </Button>
          </div>
        }
      />
      <Dialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        aria-labelledby="public-token-title">
        <DialogTitle id="public-token-title">
          {confirming === "delete"
            ? "Delete the public token?"
            : "Generate a new public token?"}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            Links you already shared stop working.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setConfirming(null)}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={() => {
              if (confirming === "delete") deleteToken();
              else generate();
              setConfirming(null);
            }}>
            {confirming === "delete" ? "Delete" : "Generate"}
          </Button>
        </DialogActions>
      </Dialog>
    </TitleCard>
  );
}

import { Button, CircularProgress } from "@mui/material";
import { useState } from "react";

import Text from "../../../../components/Text";
import { startImportPrivacy } from "../../../../services/redux/modules/import/thunk";
import { ImporterStateType } from "../../../../services/redux/modules/import/types";
import { useAppDispatch } from "../../../../services/redux/tools";

import s from "./index.module.css";

interface PrivacyProps {
  onSwitchType: (type: ImporterStateType) => void;
}

export default function Privacy({ onSwitchType }: PrivacyProps) {
  const dispatch = useAppDispatch();
  const [files, setFiles] = useState<FileList | null>(null);
  const [loading, setLoading] = useState(false);

  const onImport = async () => {
    setLoading(true);
    if (!files) {
      return;
    }
    await dispatch(startImportPrivacy({ files }));
    setLoading(false);
  };

  const wrongFiles = (() => {
    if (!files) {
      return false;
    }
    return Array.from(Array(files.length).keys()).some(
      (i) => !files.item(i)?.name.startsWith("StreamingHistory"),
    );
  })();

  // Extended streaming history files (Streaming_History_Audio_*) picked in the wrong importer.
  const extendedFiles = (() => {
    if (!files) {
      return false;
    }
    return Array.from(Array(files.length).keys()).some((i) =>
      files.item(i)?.name.startsWith("Streaming_History_"),
    );
  })();

  return (
    <div>
      <Text className={s.import} size="normal">
        Here you can import previous data from Spotify privacy data. You can
        request them{" "}
        <a
          target="_blank"
          href="https://www.spotify.com/us/account/privacy/"
          rel="noreferrer">
          here
        </a>
        . It usually takes a week for them to get back to you. Once received,
        upload here your files beginning with <code>StreamingHistory</code>.
      </Text>
      <label htmlFor="contained-button-file">
        <input
          accept=".json"
          id="contained-button-file"
          multiple
          type="file"
          style={{ display: "none" }}
          onChange={(ev) => setFiles(ev.target.files)}
        />
        <Button component="span">
          Select your StreamingHistoryX.json files
        </Button>
      </label>
      {files &&
        Array.from(Array(files.length).keys()).map((i) => (
          <Text key={i} element="div" size="normal">
            {files.item(i)?.name}
          </Text>
        ))}
      {extendedFiles && (
        <div className={s.alert}>
          <Text size="normal">
            These look like <b>Extended streaming history</b> files. Switch the
            import type and select only the <code>Streaming_History_Audio</code>{" "}
            files.
          </Text>
          <Button
            variant="contained"
            style={{ marginTop: 8 }}
            onClick={() => onSwitchType(ImporterStateType.fullPrivacy)}>
            Switch to Extended streaming history
          </Button>
        </div>
      )}
      {wrongFiles && !extendedFiles && (
        <Text className={s.alert} size="normal">
          Some file do not being with <code>StreamingHistory</code>, import
          might not work
        </Text>
      )}
      {files && !wrongFiles && (
        <Text className={s.noalert} size="normal">
          Everything looks fine for the import to work
        </Text>
      )}
      {files && !extendedFiles && (
        <div className={s.importButton}>
          {!loading && (
            <Button variant="contained" onClick={() => onImport()}>
              Import
            </Button>
          )}
          {loading && <CircularProgress size={16} />}
        </div>
      )}
    </div>
  );
}

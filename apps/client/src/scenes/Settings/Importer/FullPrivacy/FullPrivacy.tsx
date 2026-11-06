import { Button, CircularProgress } from "@mui/material";
import { useState } from "react";

import Text from "../../../../components/Text";
import { startImportFullPrivacy } from "../../../../services/redux/modules/import/thunk";
import { useAppDispatch } from "../../../../services/redux/tools";

import s from "./index.module.css";

export default function FullPrivacy() {
  const dispatch = useAppDispatch();
  const [files, setFiles] = useState<File[] | null>(null);
  const [loading, setLoading] = useState(false);

  // Streaming_History_Video_* holds video podcasts only; the importer would skip every row.
  const videoFiles = files?.filter((f) =>
    f.name.startsWith("Streaming_History_Video"),
  );
  const audioFiles = files?.filter(
    (f) => !f.name.startsWith("Streaming_History_Video"),
  );

  const onImport = async () => {
    setLoading(true);
    if (!audioFiles) {
      return;
    }
    await dispatch(startImportFullPrivacy({ files: audioFiles }));
    setLoading(false);
  };

  const wrongFiles = (audioFiles ?? []).some(
    (f) => !f.name.startsWith("Streaming_History_Audio"),
  );

  return (
    <div>
      <Text className={s.import} size="normal">
        Here you can import previous data from Spotify privacy data. This is the
        data you requested by mail specifically asking for extended data. It
        usually takes a few weeks for them to get back to you. Once received,
        upload here your files beginning with&nbsp;
        <code>Streaming_History_Audio</code>
        .
        <br />
        Read more&nbsp;
        <a
          target="_blank"
          href="https://www.spotify.com/account/privacy/"
          rel="noreferrer">
          here
        </a>
      </Text>
      <label htmlFor="contained-button-file">
        <input
          accept=".json"
          id="contained-button-file"
          multiple
          type="file"
          style={{ display: "none" }}
          onChange={(ev) =>
            setFiles(ev.target.files ? Array.from(ev.target.files) : null)
          }
        />
        <Button component="span">
          Select your Streaming_History_Audio.json files
        </Button>
      </label>
      {audioFiles?.map((f) => (
        <Text key={f.name} element="div" size="normal">
          {f.name}
        </Text>
      ))}
      {videoFiles && videoFiles.length > 0 && (
        <Text className={s.noalert} size="normal">
          Skipping {videoFiles.length} <code>Streaming_History_Video</code>{" "}
          {videoFiles.length === 1 ? "file" : "files"}: video podcasts are not
          imported
        </Text>
      )}
      {wrongFiles && (
        <Text className={s.alert} size="normal">
          Some file do not being with <code>Streaming_History_Audio</code>,
          import might not work
        </Text>
      )}
      {audioFiles && audioFiles.length > 0 && !wrongFiles && (
        <Text className={s.noalert} size="normal">
          Everything looks fine for the import to work
        </Text>
      )}
      {audioFiles && audioFiles.length > 0 && (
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

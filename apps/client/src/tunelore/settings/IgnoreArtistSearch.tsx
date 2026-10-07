import { Button, TextField } from "@mui/material";
import { useEffect, useState } from "react";

import Text from "../../components/Text";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import type { TuneloreFeed } from "../common/useTuneloreFeed";
import type { ArtistHit, UntrackedArtist } from "../types";
import { searchableQuery, spotifyArtistUrl } from "./recommended";

import s from "./index.module.css";

const DEBOUNCE_MS = 350;

interface IgnoreArtistSearchProps {
  feed: TuneloreFeed<UntrackedArtist[]>;
}

/** Search Spotify for any artist and add it to the ignored list. */
export default function IgnoreArtistSearch({ feed }: IgnoreArtistSearchProps) {
  const dispatch = useAppDispatch();
  const [input, setInput] = useState("");
  const [hits, setHits] = useState<ArtistHit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const query = searchableQuery(input);

  useEffect(() => {
    if (query === null) {
      setHits(null);
      setFailed(false);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      tuneloreApi
        .searchArtists(query)
        .then(({ data }) => {
          if (!cancelled) {
            setHits(data);
            setFailed(false);
          }
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const ignoredIds = new Set((feed.data ?? []).map((a) => a.artistId));

  const ignore = async (hit: ArtistHit) => {
    setBusy(true);
    try {
      await tuneloreApi.untrackArtist(hit.id, hit.name);
      feed.mutate((current) =>
        [
          ...current,
          {
            artistId: hit.id,
            artistName: hit.name,
            at: new Date().toISOString(),
            inLibrary: false,
          },
        ].sort((a, b) => a.artistName.localeCompare(b.artistName)),
      );
      setInput("");
    } catch {
      dispatch(
        alertMessage({ level: "error", message: "Could not ignore artist" }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={s.search}>
      <TextField
        size="small"
        label="Add artist"
        placeholder="Search Spotify"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        slotProps={{
          htmlInput: {
            maxLength: 100,
            "aria-label": "Search an artist to ignore",
          },
        }}
      />
      {failed && <Text size="small">Search failed. Try again.</Text>}
      {hits?.length === 0 && (
        <Text size="small" greyed>
          No artist found.
        </Text>
      )}
      {hits?.map((hit) => (
        <div key={hit.id} className={s.artistRow}>
          {hit.image ? (
            <img className={s.avatar} src={hit.image} alt="" />
          ) : (
            <span className={s.avatar} aria-hidden />
          )}
          <a
            className={s.artistName}
            href={spotifyArtistUrl(hit.id)}
            target="_blank"
            rel="noreferrer">
            {hit.name}
          </a>
          <Button
            size="small"
            disabled={busy || ignoredIds.has(hit.id)}
            aria-label={`Ignore ${hit.name}`}
            onClick={() => void ignore(hit)}>
            {ignoredIds.has(hit.id) ? "Ignored" : "Ignore"}
          </Button>
        </div>
      ))}
    </div>
  );
}

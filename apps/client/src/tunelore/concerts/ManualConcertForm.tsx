import {
  ArrowDownward,
  ArrowUpward,
  DeleteOutlined,
} from "@mui/icons-material";
import {
  Button,
  FormControlLabel,
  IconButton,
  Radio,
  Switch,
  TextField,
} from "@mui/material";
import { isAxiosError } from "axios";
import { FormEvent, useState } from "react";

import type { ManualConcertDraft } from "./concertArchives";

import s from "./index.module.css";

const EMPTY: ManualConcertDraft = {
  title: "",
  date: "",
  venueName: "",
  city: "",
  isFestival: false,
  artists: [{ name: "", headliner: true }],
  probableSetlists: [],
};

interface Props {
  initial?: ManualConcertDraft;
  onSubmit: (d: ManualConcertDraft) => Promise<void>;
  submitLabel: string;
  /** Probable setlists can only be added when the concert is created. */
  showProbable: boolean;
}

/** Concert details typed by hand or prefilled from concertarchives.org. */
export default function ManualConcertForm({
  initial,
  onSubmit,
  submitLabel,
  showProbable,
}: Props) {
  const [d, setD] = useState<ManualConcertDraft>(initial ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (patch: Partial<ManualConcertDraft>) =>
    setD((prev) => ({ ...prev, ...patch }));
  const setActs = (artists: ManualConcertDraft["artists"]) =>
    set({
      artists,
      // A setlist without its act cannot be saved
      probableSetlists: d.probableSetlists.filter((p) =>
        artists.some((a) => a.name === p.act),
      ),
    });
  const move = (i: number, by: number) => {
    const next = [...d.artists];
    const [act] = next.splice(i, 1);
    next.splice(i + by, 0, act!);
    setActs(next);
  };

  const acts = d.artists.filter((a) => a.name.trim());
  const ready =
    d.title.trim() && d.date && d.venueName.trim() && acts.length > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        ...d,
        endDate: d.endDate || undefined,
        artists: acts.map((a) => ({ ...a, name: a.name.trim() })),
      });
    } catch (err) {
      setError(
        (isAxiosError(err) && err.response?.data?.error) ||
          "Could not save the concert",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={s.manualForm}>
      <TextField
        label="Title"
        value={d.title}
        onChange={(e) => set({ title: e.target.value })}
        required
      />
      <div className={s.manualRow}>
        <TextField
          label="Date"
          type="date"
          value={d.date}
          onChange={(e) => set({ date: e.target.value })}
          slotProps={{ inputLabel: { shrink: true } }}
          required
        />
        <TextField
          label="End date"
          type="date"
          value={d.endDate ?? ""}
          onChange={(e) => set({ endDate: e.target.value || undefined })}
          slotProps={{
            inputLabel: { shrink: true },
            htmlInput: { min: d.date },
          }}
        />
      </div>
      <div className={s.manualRow}>
        <TextField
          label="Venue"
          value={d.venueName}
          onChange={(e) => set({ venueName: e.target.value })}
          required
        />
        <TextField
          label="City"
          value={d.city}
          onChange={(e) => set({ city: e.target.value })}
        />
      </div>
      <FormControlLabel
        control={
          <Switch
            checked={d.isFestival}
            onChange={(e) => set({ isFestival: e.target.checked })}
          />
        }
        label="Festival"
      />
      <h3 className={s.sectionTitle}>Lineup</h3>
      {d.artists.map((a, i) => (
        <div key={i} className={s.manualAct}>
          <Radio
            size="small"
            checked={a.headliner}
            onChange={() =>
              setActs(d.artists.map((x, j) => ({ ...x, headliner: j === i })))
            }
            slotProps={{ input: { "aria-label": "Headliner" } }}
          />
          <TextField
            size="small"
            label={a.headliner ? "Headliner" : "Act"}
            value={a.name}
            onChange={(e) =>
              setActs(
                d.artists.map((x, j) =>
                  j === i ? { ...x, name: e.target.value } : x,
                ),
              )
            }
          />
          <IconButton
            size="small"
            aria-label="Move up"
            disabled={i === 0}
            onClick={() => move(i, -1)}>
            <ArrowUpward fontSize="small" />
          </IconButton>
          <IconButton
            size="small"
            aria-label="Move down"
            disabled={i === d.artists.length - 1}
            onClick={() => move(i, 1)}>
            <ArrowDownward fontSize="small" />
          </IconButton>
          <IconButton
            size="small"
            aria-label="Remove act"
            disabled={d.artists.length === 1}
            onClick={() => {
              const next = d.artists.filter((_, j) => j !== i);
              if (a.headliner) next[0] = { ...next[0]!, headliner: true };
              setActs(next);
            }}>
            <DeleteOutlined fontSize="small" />
          </IconButton>
        </div>
      ))}
      <Button
        className={s.manualAdd}
        onClick={() => setActs([...d.artists, { name: "", headliner: false }])}>
        Add act
      </Button>
      {showProbable && d.probableSetlists.length > 0 && (
        <>
          <h3 className={s.sectionTitle}>Probable setlists</h3>
          <p className={s.note}>
            No exact setlist exists; these are setlist.fm's closest ones from
            other shows. They don't count as songs heard live. Refresh the
            setlists on the concert page if setlist.fm gets the real one.
          </p>
          {d.probableSetlists.map((p) => (
            <div key={p.act} className={s.manualAct}>
              <span>
                {p.act}: probable setlist from {p.date}, {p.songs.length} songs
              </span>
              <IconButton
                size="small"
                aria-label="Remove setlist"
                onClick={() =>
                  set({
                    probableSetlists: d.probableSetlists.filter((x) => x !== p),
                  })
                }>
                <DeleteOutlined fontSize="small" />
              </IconButton>
            </div>
          ))}
        </>
      )}
      {error && <p className={s.manualError}>{error}</p>}
      <Button type="submit" variant="contained" disabled={busy || !ready}>
        {submitLabel}
      </Button>
    </form>
  );
}

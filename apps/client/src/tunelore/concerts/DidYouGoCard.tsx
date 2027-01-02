import { Button } from "@mui/material";
import { useState } from "react";
import { Link } from "react-router-dom";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { concertsApi } from "../api";
import { formatEventDateTime } from "../dates";
import type { ConcertListItemDto } from "../types";
import RemoveConcertDialog from "./RemoveConcertDialog";
import { concertStart } from "./status";

import s from "./index.module.css";

/** "I went" marks the concert as went; "Didn't go" removes it from My concerts. */
export function answerDidYouGo(
  entryId: string,
  went: boolean,
): Promise<unknown> {
  return went
    ? concertsApi.updateEntry(entryId, { status: "completed" })
    : concertsApi.deleteEntry(entryId);
}

/** Planned concerts that are over: "Did you go?" (answerDidYouGo). */
export default function DidYouGoCard({
  items,
  onAnswered,
}: {
  items: ConcertListItemDto[];
  onAnswered: () => void;
}) {
  const dispatch = useAppDispatch();
  const [removing, setRemoving] = useState<ConcertListItemDto | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const answer = async (item: ConcertListItemDto, went: boolean) => {
    setBusy(item.entry._id);
    try {
      await answerDidYouGo(item.entry._id, went);
      setRemoving(null);
      onAnswered();
    } catch {
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not save your answer.",
        }),
      );
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className={s.didYouGo} aria-labelledby="tl-did-you-go">
      <h2 id="tl-did-you-go" className={s.sectionTitle}>
        Did you go?
      </h2>
      {items.map((i) => (
        <div key={i.entry._id} className={s.didYouGoRow}>
          <Link
            to={`/concerts/${encodeURIComponent(i.event.key)}`}
            className={s.didYouGoText}>
            <strong>{i.event.title}</strong>
            <span className={s.note}>
              {[formatEventDateTime(concertStart(i.event)), i.event.city]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </Link>
          <div className={s.chips}>
            <Button
              size="small"
              variant="contained"
              disabled={busy === i.entry._id}
              onClick={() => void answer(i, true)}>
              I went
            </Button>
            <Button
              size="small"
              color="inherit"
              disabled={busy === i.entry._id}
              onClick={() => setRemoving(i)}>
              Didn't go
            </Button>
          </div>
        </div>
      ))}
      <RemoveConcertDialog
        open={removing !== null}
        didntGo
        busy={busy !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && void answer(removing, false)}
      />
    </section>
  );
}

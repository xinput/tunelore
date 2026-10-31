import { Button } from "@mui/material";
import { useState } from "react";
import { Link } from "react-router-dom";

import { concertsApi } from "../api";
import { formatEventDateTime } from "../dates";
import type { ConcertListItemDto } from "../types";
import { concertStart } from "./status";

import s from "./index.module.css";

/** Planned concerts that are over: "Did you go?" marks them completed or dropped. */
export default function DidYouGoCard({
  items,
  onAnswered,
}: {
  items: ConcertListItemDto[];
  onAnswered: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const answer = async (item: ConcertListItemDto, went: boolean) => {
    setBusy(item.entry._id);
    try {
      await concertsApi.updateEntry(item.entry._id, {
        status: went ? "completed" : "dropped",
      });
      onAnswered();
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
              onClick={() => void answer(i, false)}>
              Didn't go
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}

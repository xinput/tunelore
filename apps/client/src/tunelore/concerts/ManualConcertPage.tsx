import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { concertsApi } from "../api";
import RadarPage from "../common/RadarPage";
import { decodeDraft } from "./concertArchives";
import ManualConcertForm from "./ManualConcertForm";

import s from "./index.module.css";

/** /concerts/new, optionally with #ca=<draft> from the bookmarklet. */
export default function ManualConcertPage() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const encoded = /^#ca=(.+)$/.exec(hash)?.[1];
  const draft = useMemo(
    () => (encoded ? decodeDraft(encoded) : null),
    [encoded],
  );

  return (
    <RadarPage
      title="Add a concert"
      subtitle="For concerts that Eventim and setlist.fm don't have"
      cardTitle="Concert details">
      {encoded && !draft && (
        <p className={s.manualError}>Could not read the concert data</p>
      )}
      {draft?.sourceUrl && (
        <p className={s.note}>
          From{" "}
          <a href={draft.sourceUrl} target="_blank" rel="noreferrer">
            concertarchives.org
          </a>
          . Check the details, then save.
        </p>
      )}
      <ManualConcertForm
        key={encoded ?? ""}
        initial={draft ?? undefined}
        showProbable
        submitLabel="Save"
        onSubmit={async (d) => {
          const { data } = await concertsApi.addManual(d);
          navigate(`/concerts/${encodeURIComponent(data.eventKey)}`);
        }}
      />
    </RadarPage>
  );
}

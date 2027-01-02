import { TextField } from "@mui/material";
import { useEffect, useState } from "react";

interface NumberFieldProps {
  label: string;
  value: number | null;
  nullable?: boolean;
  onCommit: (value: number | null) => Promise<boolean>;
}

// Saves on blur, only when the value changed. Reverts the draft if the save fails.
export default function NumberField({
  label,
  value,
  nullable,
  onCommit,
}: NumberFieldProps) {
  const toText = (v: number | null) => (v === null ? "" : String(v));
  const [draft, setDraft] = useState(toText(value));

  useEffect(() => {
    setDraft(toText(value));
  }, [value]);

  const commit = async (input: HTMLInputElement | HTMLTextAreaElement) => {
    // "1,2,3" reads as an empty value; it must not clear the setting
    if (input.validity.badInput) {
      input.value = toText(value);
      setDraft(toText(value));
      await onCommit(Number.NaN);
      return;
    }
    const trimmed = draft.trim();
    let next: number | null;
    if (trimmed === "") {
      next = null;
    } else {
      next = Number(trimmed);
      if (!Number.isFinite(next)) {
        await onCommit(Number.NaN);
        setDraft(toText(value));
        return;
      }
    }
    if (next === value) {
      setDraft(toText(value));
      return;
    }
    if (next === null && !nullable) {
      setDraft(toText(value));
      return;
    }
    if (!(await onCommit(next))) setDraft(toText(value));
  };

  return (
    <TextField
      size="small"
      type="number"
      label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        commit(e.target).catch(console.error);
      }}
    />
  );
}

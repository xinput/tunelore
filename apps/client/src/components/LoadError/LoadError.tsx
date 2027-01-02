import { Button } from "@mui/material";
import { ReactNode } from "react";

import { retryFailedLoads, useLoadsStuck } from "../../services/loads";
import Text from "../Text";

import s from "./index.module.css";

/** A failed request, with a button to try again. */
export default function LoadError({ text }: { text: string }) {
  return (
    <div className={s.root} role="alert">
      <Text size="normal">{text}</Text>
      <Button size="small" onClick={retryFailedLoads}>
        Retry
      </Button>
    </div>
  );
}

/** A loading state that turns into an error once its request failed. */
export function PendingLoad({ children }: { children: ReactNode }) {
  return useLoadsStuck() ? <LoadError text="Could not load this." /> : children;
}

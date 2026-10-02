import { Chip, Stack } from "@mui/material";

import type { Reasons } from "../types";

export default function ReasonBadge({ reasons }: { reasons: Reasons }) {
  return (
    <Stack direction="row" spacing={0.5}>
      {reasons.followed && (
        <Chip
          size="small"
          variant="outlined"
          color="primary"
          label="Followed"
        />
      )}
      {reasons.plays > 0 && (
        <Chip
          size="small"
          variant="outlined"
          label={`${reasons.plays} plays`}
        />
      )}
    </Stack>
  );
}

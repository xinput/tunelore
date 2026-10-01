import { Typography } from "@mui/material";

export default function EmptyFeed({ text }: { text: string }) {
  return (
    <Typography color="text.secondary" align="center" sx={{ py: 6 }}>
      {text}
    </Typography>
  );
}

import { Skeleton } from "@mui/material";

import ChartCard from "../../ChartCard";
import { PendingLoad } from "../../LoadError";

interface LoadingImplementedChartProps {
  title: string;
  className?: string;
}

export default function LoadingImplementedChart({
  title,
  className,
}: LoadingImplementedChartProps) {
  return (
    <ChartCard title={title} className={className}>
      <PendingLoad>
        <Skeleton variant="rectangular" height="100%" width="100%" />
      </PendingLoad>
    </ChartCard>
  );
}

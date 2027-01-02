import {
  BarChart,
  XAxis,
  Bar as RBar,
  Tooltip,
  YAxis,
  ResponsiveContainer,
} from "recharts";
import { ContentType } from "recharts/types/component/Tooltip";

interface BarProps {
  data: { x: number | string; y: number }[];
  customXTick?: React.ComponentProps<typeof XAxis>["tick"];
  /** Room for the ticks; images need more than the default 30. */
  xAxisHeight?: number;
  xFormat?: React.ComponentProps<typeof XAxis>["tickFormatter"];
  yFormat?: React.ComponentProps<typeof YAxis>["tickFormatter"];
  customTooltip?: ContentType<any, any>;
}

export default function Bar({
  data,
  xFormat,
  yFormat,
  customXTick,
  xAxisHeight,
  customTooltip,
}: BarProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <XAxis
          dataKey="x"
          tickFormatter={xFormat}
          tick={customXTick}
          height={xAxisHeight}
          // Evenly spaced labels that never touch; image ticks all show
          interval={customXTick ? 0 : "equidistantPreserveStart"}
          minTickGap={12}
        />
        <YAxis dataKey="y" tickFormatter={yFormat} width="auto" />
        <RBar
          dataKey="y"
          fill="var(--accent)"
          radius={[4, 4, 0, 0]}
          maxBarSize={36}
        />
        <Tooltip
          wrapperStyle={{ zIndex: 10 }}
          contentStyle={{
            backgroundColor: "var(--tl-surface-hover)",
            border: "none",
            borderRadius: 10,
            fontSize: 13,
          }}
          cursor={{ fill: "rgba(229,231,235,0.04)" }}
          labelStyle={{ color: "var(--text-on-light)" }}
          content={customTooltip}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

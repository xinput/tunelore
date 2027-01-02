import {
  LineChart,
  Line as RLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { ContentType } from "recharts/types/component/Tooltip";

import { DateWithPrecision } from "../../../services/stats";

interface LineProps<
  D extends { x: number; y: number; dateWithPrecision: DateWithPrecision },
> {
  data: D[];
  xFormat?: React.ComponentProps<typeof XAxis>["tickFormatter"];
  yFormat?: React.ComponentProps<typeof YAxis>["tickFormatter"];
  customTooltip?: ContentType<any, any>;
}

export default function Line<
  D extends { x: number; y: number; dateWithPrecision: DateWithPrecision },
>({ data, xFormat, yFormat, customTooltip }: LineProps<D>) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data}>
        <RLine
          connectNulls
          type="monotone"
          dataKey="y"
          fill="var(--accent)"
          stroke="var(--accent)"
          strokeWidth={2}
          // A line needs two points; a single one would show nothing
          dot={data.length === 1}
        />
        <XAxis
          name="X"
          domain={["dataMin", "dataMax"]}
          dataKey="x"
          tickFormatter={xFormat}
          interval="equidistantPreserveStart"
          minTickGap={12}
        />
        <YAxis
          domain={["dataMin", "dataMax"]}
          tickFormatter={yFormat}
          width="auto"
        />
        <Tooltip
          wrapperStyle={{ zIndex: 10 }}
          contentStyle={{
            backgroundColor: "var(--tl-surface-hover)",
            border: "none",
            borderRadius: 10,
            fontSize: 13,
          }}
          cursor={{ stroke: "rgba(229,231,235,0.2)" }}
          labelStyle={{ color: "var(--text-on-light)" }}
          content={customTooltip}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

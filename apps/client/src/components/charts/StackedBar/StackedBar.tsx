import React from "react";
import {
  BarChart,
  XAxis,
  Bar as RBar,
  Tooltip,
  YAxis,
  ResponsiveContainer,
} from "recharts";
import { ContentType } from "recharts/types/component/Tooltip";

import { getColor } from "../../../services/colors";

export interface StackedBarProps {
  data: ({ x: number | string } & { [o: string]: number })[];
  customXTick?: React.ComponentProps<typeof XAxis>["tick"];
  xFormat?: React.ComponentProps<typeof XAxis>["tickFormatter"];
  yFormat?: React.ComponentProps<typeof YAxis>["tickFormatter"];
  customTooltip?: ContentType<any, any>;
}

export default function Bar({
  data,
  xFormat,
  yFormat,
  customXTick,
  customTooltip,
}: StackedBarProps) {
  const allKeys = data.reduce<Set<string>>((acc, curr) => {
    Object.keys(curr)
      .filter((key) => key !== "x")
      .forEach((key) => acc.add(key));
    return acc;
  }, new Set());

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <XAxis
          dataKey="x"
          tickFormatter={xFormat}
          tick={customXTick}
          // Evenly spaced labels that never touch; image ticks all show
          interval={customXTick ? 0 : "equidistantPreserveStart"}
          minTickGap={12}
        />
        <YAxis tickFormatter={yFormat} width="auto" />
        {Array.from(allKeys).map((k, index) => (
          <RBar
            key={k}
            stackId="only"
            dataKey={k}
            fill={getColor(index)}
            maxBarSize={36}
          />
        ))}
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

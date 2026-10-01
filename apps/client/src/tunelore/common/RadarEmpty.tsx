import { ReactNode } from "react";

import Text from "../../components/Text";

export default function RadarEmpty({
  text,
  action,
}: {
  text: string;
  action?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 16,
        padding: "48px 0",
        textAlign: "center",
      }}>
      <img
        src="/no_data_faded.png"
        alt=""
        style={{ maxWidth: 160, width: "100%" }}
      />
      <Text size="normal">{text}</Text>
      {action}
    </div>
  );
}

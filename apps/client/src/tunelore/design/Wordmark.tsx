import { useId } from "react";

interface WordmarkProps {
  height: number;
  title?: string;
  className?: string;
}

/** The TUNELORE wordmark, redrawn as SVG; the gradient three-bar E is the brand accent. */
export default function Wordmark({ height, title, className }: WordmarkProps) {
  const gradient = `tl-wm-${useId().replace(/:/g, "")}`;
  return (
    <svg
      viewBox="0 0 616 100"
      height={height}
      width={(height * 616) / 100}
      role="img"
      aria-label={title ?? "Tunelore"}
      className={className}
      style={{ display: "block", flex: "none" }}>
      <defs>
        <linearGradient
          id={gradient}
          x1="242"
          y1="14"
          x2="296"
          y2="86"
          gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00E5AB" />
          <stop offset="1" stopColor="#3B82F6" />
        </linearGradient>
      </defs>
      <g fill="#E5E7EB">
        <rect x="0" y="14" width="64" height="13" />
        <rect x="25.5" y="14" width="13" height="72" />
        <rect x="164" y="14" width="13" height="72" />
        <rect x="209" y="14" width="13" height="72" />
        <polygon points="164,14 182,14 222,86 204,86" />
        <rect x="316" y="14" width="13" height="72" />
        <rect x="316" y="73" width="50" height="13" />
        <rect x="484" y="14" width="13" height="72" />
        <polygon points="508,55 522,55 542,86 527,86" />
        <rect x="562" y="14" width="13" height="72" />
        <rect x="562" y="14" width="52" height="13" />
        <rect x="562" y="43.5" width="46" height="13" />
        <rect x="562" y="73" width="52" height="13" />
      </g>
      <g fill="none" stroke="#E5E7EB" strokeWidth="13">
        <path d="M90.5 14V56A23.5 23.5 0 0 0 137.5 56V14" />
        <ellipse cx="425" cy="50" rx="32.5" ry="29.5" />
        <path d="M490.5 20.5H514A17.25 17.25 0 0 1 514 55H490.5" />
      </g>
      <g fill={`url(#${gradient})`}>
        <rect x="242" y="14" width="54" height="13" />
        <rect x="242" y="43.5" width="54" height="13" />
        <rect x="242" y="73" width="54" height="13" />
      </g>
    </svg>
  );
}

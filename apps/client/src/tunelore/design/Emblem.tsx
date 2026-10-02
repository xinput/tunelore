interface EmblemProps {
  size: number;
  className?: string;
}

/** The brand emblem. Decorative: it always sits next to the wordmark, which carries the name. */
export default function Emblem({ size, className }: EmblemProps) {
  return (
    <img
      src="/brand/emblem.png"
      alt=""
      width={size}
      height={Math.round((size * 280) / 270)}
      className={className}
      style={{ display: "block", flex: "none" }}
    />
  );
}

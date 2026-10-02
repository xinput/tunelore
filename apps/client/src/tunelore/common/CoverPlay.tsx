import { PlayArrow } from "@mui/icons-material";
import { IconButton } from "@mui/material";

import s from "../../components/PlayButton/index.module.css";
import own from "./CoverPlay.module.css";

const FALLBACK = "/no_data.png";

interface CoverPlayProps {
  src: string | null;
  alt: string;
  label?: string;
  /** Short label shown over the bottom edge of the cover, e.g. "Festival". */
  badge?: string;
  /** "accent" draws attention (e.g. Festival); "neutral" labels every item (e.g. release type). */
  badgeTone?: "accent" | "neutral";
  onPlay?: () => void;
}

export default function CoverPlay({
  src,
  alt,
  label = "Play",
  badge,
  badgeTone = "accent",
  onPlay,
}: CoverPlayProps) {
  return (
    <div className={s.root}>
      <img
        key={src}
        src={src ?? FALLBACK}
        alt={alt}
        width={48}
        height={48}
        data-cover-image
        className={s.image}
        onError={(e) => {
          if (!e.currentTarget.src.endsWith(FALLBACK)) {
            e.currentTarget.src = FALLBACK;
          }
        }}
      />
      {badge && (
        <span className={`${own.badge} ${own[badgeTone]}`}>{badge}</span>
      )}
      {onPlay && (
        <IconButton onClick={onPlay} aria-label={label} data-cover-play>
          <PlayArrow className={s.icon} />
        </IconButton>
      )}
    </div>
  );
}

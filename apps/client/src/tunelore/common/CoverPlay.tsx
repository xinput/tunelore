import { PlayArrow } from "@mui/icons-material";
import { IconButton } from "@mui/material";
import clsx from "clsx";

import s from "../../components/PlayButton/index.module.css";

const FALLBACK = "/no_data.png";

interface CoverPlayProps {
  src: string | null;
  alt: string;
  onPlay?: () => void;
}

export default function CoverPlay({ src, alt, onPlay }: CoverPlayProps) {
  return (
    <div className={s.root}>
      <img
        src={src ?? FALLBACK}
        alt={alt}
        width={48}
        height={48}
        className={clsx("play-image", s.image)}
        onError={(e) => {
          if (!e.currentTarget.src.endsWith(FALLBACK)) {
            e.currentTarget.src = FALLBACK;
          }
        }}
      />
      {onPlay && (
        <IconButton onClick={onPlay} aria-label="Play" className="play-button">
          <PlayArrow className={s.icon} />
        </IconButton>
      )}
    </div>
  );
}

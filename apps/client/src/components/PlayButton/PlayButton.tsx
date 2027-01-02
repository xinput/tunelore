import { PlayArrow } from "@mui/icons-material";
import { IconButton } from "@mui/material";
import clsx from "clsx";

import { useIsGuest } from "../../services/hooks/hooks";
import { playTrack } from "../../services/redux/modules/user/thunk";
import { useAppDispatch } from "../../services/redux/tools";
import { SpotifyImage } from "../../services/types";
import IdealImage from "../IdealImage";

import s from "./index.module.css";

interface PlayButtonProps {
  id: string;
  /** Song title, for the button's accessible name. */
  name?: string;
  covers: SpotifyImage[];
  className?: string;
}

export default function PlayButton({
  id,
  name,
  covers,
  className,
}: PlayButtonProps) {
  const dispatch = useAppDispatch();
  // Playing needs a login: on a share link only the cover is shown
  const isGuest = useIsGuest();

  const play = () => {
    dispatch(playTrack(id));
  };

  return (
    <div className={clsx(s.root, className)}>
      <IdealImage
        images={covers}
        size={48}
        className={clsx(!isGuest && "play-image", s.image)}
      />
      {!isGuest && (
        <IconButton
          onClick={play}
          className="play-button"
          aria-label={name ? `Play ${name}` : "Play"}>
          <PlayArrow className={s.icon} />
        </IconButton>
      )}
    </div>
  );
}

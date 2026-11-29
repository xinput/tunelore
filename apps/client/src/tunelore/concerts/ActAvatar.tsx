import { getAtLeastImage } from "../../services/tools";
import type { LineupActDto } from "../types";
import { initials } from "./status";

import s from "./index.module.css";

interface Props {
  name: string;
  act: LineupActDto | undefined;
  small?: boolean;
}

/** An act's Spotify image, or its initials when it is not in the library. */
export default function ActAvatar({ name, act, small }: Props) {
  const className = small ? `${s.avatar} ${s.avatarSmall}` : s.avatar;
  const image =
    act && act.images.length > 0
      ? getAtLeastImage(act.images, small ? 32 : 40)
      : null;
  if (image) return <img className={className} src={image} alt="" />;
  return (
    <span className={className} aria-hidden>
      {initials(name)}
    </span>
  );
}

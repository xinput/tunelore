import { useState } from "react";

import s from "./Avatar.module.css";

interface AvatarProps {
  /** Spotify profile picture; initials when missing or not loading. */
  url?: string | null;
  initials: string;
  /** The round box: size, background and font of the initials. */
  className: string;
}

/** A user's Spotify profile picture, or their initials. */
export default function Avatar({ url, initials, className }: AvatarProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const show = url && failed !== url;
  return (
    <span className={className} aria-hidden>
      {show ? (
        <img
          className={s.image}
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(url)}
        />
      ) : (
        initials
      )}
    </span>
  );
}

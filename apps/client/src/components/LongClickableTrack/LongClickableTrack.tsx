import { cloneElement, ReactElement } from "react";

import {
  useBooleanState,
  useIsGuest,
  useLongPress,
} from "../../services/hooks/hooks";
import { Album, Artist, Track } from "../../services/types";
import Dialog from "../Dialog";
import TrackOptionsContent from "../TrackOptionsContent";

interface LongClickableTrackProps {
  children: ReactElement;
  track: Track;
  album?: Album;
  artists?: Artist[];
}

export default function LongClickableTrack({
  children,
  track,
  album,
  artists,
}: LongClickableTrackProps) {
  const [isOpen, open, close] = useBooleanState();
  const divProps = useLongPress(open);
  const isGuest = useIsGuest();

  // The options need a login, like in TrackOptions
  if (isGuest) return children;

  return (
    <>
      {cloneElement(children, divProps)}
      <Dialog title={track.name} onClose={close} open={isOpen} fullWidth>
        <TrackOptionsContent
          track={track}
          album={album}
          artists={artists}
          onClose={close}
        />
      </Dialog>
    </>
  );
}

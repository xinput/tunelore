import { useMobile } from "../../services/hooks/hooks";
import { setPlaylistContext } from "../../services/redux/modules/playlist/reducer";
import { playTrack } from "../../services/redux/modules/user/thunk";
import { useAppDispatch } from "../../services/redux/tools";
import { Album, Artist, Track } from "../../services/types";
import { openShareSong } from "../../tunelore/shareSong/store";
import { MenuItem } from "../ui/MenuItem/MenuItem";

interface TrackOptionsContentProps {
  onClose: () => void;
  track: Track;
  /** Given where the row knows them; enables "Share". */
  album?: Album;
  artists?: Artist[];
}

export default function TrackOptionsContent({
  onClose,
  track,
  album,
  artists,
}: TrackOptionsContentProps) {
  const dispatch = useAppDispatch();
  const [isMobile] = useMobile();

  const add = () => {
    onClose();
    dispatch(setPlaylistContext({ type: "specific", songIds: [track.id] }));
  };

  const play = () => {
    dispatch(playTrack(track.id)).catch(console.error);
  };

  const share = () => {
    onClose();
    if (album && artists) openShareSong({ track, album, artists });
  };

  return (
    <>
      {isMobile && <MenuItem onClick={play}>Play</MenuItem>}
      <MenuItem onClick={add}>Add to playlist</MenuItem>
      {album && artists && <MenuItem onClick={share}>Share</MenuItem>}
    </>
  );
}

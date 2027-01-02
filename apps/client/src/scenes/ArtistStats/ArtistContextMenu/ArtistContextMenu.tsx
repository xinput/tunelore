import BlacklistArtistDialog from "../../../components/BlacklistArtistDialog";
import ThreePoints from "../../../components/ThreePoints";
import { ThreePointItem } from "../../../components/ThreePoints/ThreePoints";
import { useIsGuest, useSheetState } from "../../../services/hooks/hooks";
import { compact, conditionalEntry } from "../../../services/tools";
import { useArtistTracking } from "../../../tunelore/artist/useArtistTracking";

interface ArtistContextMenuProps {
  artistId: string;
  artistName: string;
  blacklisted: boolean;
}

export default function ArtistContextMenu({
  artistId,
  artistName,
  blacklisted,
}: ArtistContextMenuProps) {
  const [open, setOpen, setClosed] = useSheetState();
  const tracking = useArtistTracking(artistId, artistName);
  const isGuest = useIsGuest();

  if (isGuest) return null;

  const items: Array<ThreePointItem> = compact([
    conditionalEntry(
      {
        label: tracking.untracked ? "Stop ignoring" : "Ignore artist",
        onClick: () => void tracking.toggle(),
        disabled: tracking.busy,
      },
      tracking.untracked !== null && !blacklisted,
    ),
    conditionalEntry(
      { label: "Blacklist", onClick: setOpen, style: "destructive" },
      !blacklisted,
    ),
    conditionalEntry(
      { label: "Unblacklist", onClick: setOpen, style: "destructive" },
      blacklisted,
    ),
  ]);

  return (
    <>
      <ThreePoints items={items} />
      <BlacklistArtistDialog
        blacklisted={blacklisted}
        artistId={open ? artistId : undefined}
        artistName={artistName}
        onClose={setClosed}
      />
    </>
  );
}

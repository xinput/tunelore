import { useEffect, useState } from "react";

import { VirtualElement } from "../../components/RightClickable/RightClickable";
import { compact } from "../tools";

interface UseSelectTracksProps {
  tracks: Array<{ id: string }>;
}

export function useSelectTracks({ tracks }: UseSelectTracksProps) {
  const [selectedTracks, setSelectedTracks] = useState<number[]>([]);
  const [anchor, setAnchor] = useState<VirtualElement | undefined>();

  // Another period empties the list first; more rows only make it longer
  const empty = tracks.length === 0;
  useEffect(() => {
    if (!empty) return;
    // The selection holds row numbers, which mean other songs in the new list
    setSelectedTracks([]);
    setAnchor(undefined);
  }, [empty]);

  const uniqSongIds = compact(selectedTracks.map((index) => tracks[index]?.id));

  return { anchor, setAnchor, selectedTracks, setSelectedTracks, uniqSongIds };
}

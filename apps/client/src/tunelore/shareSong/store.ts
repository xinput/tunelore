import { useSyncExternalStore } from "react";

import type { Album, Artist, Track } from "../../services/types";

/** What the share card needs; rows that list songs already hold it. */
export interface SongToShare {
  track: Track;
  album: Album;
  artists: Artist[];
}

// The track menus close (and unmount) before the dialog opens, so the
// dialog lives once in App and the menus open it through this store.
let current: SongToShare | null = null;
const listeners = new Set<() => void>();

function set(song: SongToShare | null) {
  current = song;
  listeners.forEach((l) => l());
}

export const openShareSong = (song: SongToShare) => set(song);
export const closeShareSong = () => set(null);

export function useSongToShare(): SongToShare | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

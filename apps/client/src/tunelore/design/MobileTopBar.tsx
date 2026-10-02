import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import SiderSearch from "../../components/SiderSearch";
import { useNavigate } from "../../services/hooks/useNavigate";
import Emblem from "./Emblem";
import Wordmark from "./Wordmark";

import s from "./MobileTopBar.module.css";

interface MobileTopBarProps {
  action?: ReactNode;
}

/** Mobile brand bar: emblem + wordmark, search, and an optional page action. Not sticky. */
export default function MobileTopBar({ action }: MobileTopBarProps) {
  const navigate = useNavigate();
  return (
    <header className={s.root}>
      <Link to="/" className={s.brand}>
        <Emblem size={30} />
        <Wordmark height={16} />
      </Link>
      <div className={s.actions}>
        {action}
        <SiderSearch
          iconOnly
          showShortcut={false}
          inputClassname={s.search}
          onTrackClick={(track) => navigate(`/song/${track.id}`)}
          onAlbumClick={(album) => navigate(`/album/${album.id}`)}
          onArtistClick={(artist) => navigate(`/artist/${artist.id}`)}
        />
      </div>
    </header>
  );
}

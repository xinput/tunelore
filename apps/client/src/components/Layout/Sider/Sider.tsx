import { useContext } from "react";
import { useSelector } from "react-redux";
import { useLocation } from "react-router-dom";

import { useNavigate } from "../../../services/hooks/useNavigate";
import { selectUser } from "../../../services/redux/modules/user/selector";
import { Album, Artist, Track } from "../../../services/types";
import ProfileCard from "../../../tunelore/design/ProfileCard";
import { useShareCopy } from "../../../tunelore/design/useShareCopy";
import SiderSearch from "../../SiderSearch";
import { LayoutContext } from "../LayoutContext";
import SiderCategory from "./SiderCategory/SiderCategory";
import SiderTitle from "./SiderTitle";
import { useLinks } from "./useLinks";

import s from "./index.module.css";

interface SiderProps {
  className?: string;
  releaseBadge: string | null;
}

export default function Sider({ className, releaseBadge }: SiderProps) {
  const layoutContext = useContext(LayoutContext);
  const user = useSelector(selectUser);
  const navigate = useNavigate();
  const location = useLocation();

  function goToArtist(artist: Artist) {
    navigate(`/artist/${artist.id}`);
    layoutContext.closeDrawer();
  }

  function goToTrack(track: Track) {
    navigate(`/song/${track.id}`);
    layoutContext.closeDrawer();
  }

  function goToAlbum(album: Album) {
    navigate(`/album/${album.id}`);
    layoutContext.closeDrawer();
  }

  const { toCopy, onCopy } = useShareCopy();

  const links = useLinks();

  if (!user) {
    return null;
  }

  const accountLinks = links
    .flatMap((category) => category.items)
    .filter((item) => item.section === "account");

  return (
    <div className={className ? `${s.root} ${className}` : s.root}>
      <div className={s.title}>
        <SiderTitle />
      </div>
      <SiderSearch
        showShortcut
        onTrackClick={goToTrack}
        onAlbumClick={goToAlbum}
        onArtistClick={goToArtist}
      />
      <nav aria-label="Main" className={s.nav}>
        {links.map((category) => (
          <SiderCategory
            key={category.label}
            user={user}
            pathname={location.pathname}
            category={category}
            badges={{ "/releases": releaseBadge }}
          />
        ))}
      </nav>
      <ProfileCard
        username={user.username}
        avatarUrl={user.avatarUrl}
        accountLinks={accountLinks}
        toCopy={toCopy}
        onCopy={onCopy}
      />
    </div>
  );
}

import { useContext } from "react";
import { useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { useShareLink } from "../../../services/hooks/hooks";
import { alertMessage } from "../../../services/redux/modules/message/reducer";
import { selectUser } from "../../../services/redux/modules/user/selector";
import { useAppDispatch } from "../../../services/redux/tools";
import { LayoutContext } from "../LayoutContext";
import SiderSearch from "../../SiderSearch";
import { Album, Artist, Track } from "../../../services/types";
import { useNavigate } from "../../../services/hooks/useNavigate";
import SiderCategory from "./SiderCategory/SiderCategory";
import SiderTitle from "./SiderTitle";
import s from "./index.module.css";
import { useLinks } from "./useLinks";
import ProfileCard from "../../../tunelore/design/ProfileCard";
import { useReleaseBadge } from "../../../tunelore/design/useReleaseBadge";

interface SiderProps {
  className?: string;
}

export default function Sider({ className }: SiderProps) {
  const dispatch = useAppDispatch();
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

  function copyCurrentPage() {
    if (!user?.publicToken) {
      dispatch(
        alertMessage({
          level: "error",
          message:
            "No public token generated, go to the settings page to generate one",
        }),
      );
      return;
    }
    dispatch(
      alertMessage({
        level: "info",
        message: "Copied current page to clipboard with public token",
      }),
    );
  }

  const toCopy = useShareLink();

  const links = useLinks();
  const releaseBadge = useReleaseBadge(user?.isGuest ?? true);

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
        accountLinks={accountLinks}
        toCopy={toCopy ?? ""}
        onCopy={copyCurrentPage}
      />
    </div>
  );
}

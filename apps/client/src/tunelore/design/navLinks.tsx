import {
  Home,
  HomeOutlined,
  BarChart,
  BarChartOutlined,
  MusicNote,
  MusicNoteOutlined,
  Album,
  AlbumOutlined,
  People,
  PeopleOutlined,
  Person,
  PersonOutlined,
  Settings,
  SettingsOutlined,
  ExitToApp,
  Share,
  ShareOutlined,
  Speed,
  SpeedOutlined,
  NewReleases,
  NewReleasesOutlined,
  Event,
  EventOutlined,
  AutoAwesome,
  AutoAwesomeOutlined,
} from "@mui/icons-material";

import { SiderCategory } from "../../components/Layout/Sider/types";

/** Every nav item, in display order. Pure, so tests can use the real set. */
export function buildLinks(affinityEnabled: boolean): SiderCategory[] {
  const categories: Array<SiderCategory | undefined> = [
    {
      label: "Listening",
      items: [
        {
          label: "Home",
          link: "/",
          icon: <HomeOutlined />,
          iconOn: <Home />,
          mobile: "tab",
        },
        {
          label: "Longest sessions",
          link: "/sessions",
          mobile: "more",
          icon: <SpeedOutlined />,
          iconOn: <Speed />,
        },
        {
          label: "All stats",
          link: "/all",
          mobile: "more",
          icon: <BarChartOutlined />,
          iconOn: <BarChart />,
        },
        {
          label: "Wrapped",
          link: "/wrapped",
          mobile: "more",
          restrict: "guest",
          icon: <AutoAwesomeOutlined />,
          iconOn: <AutoAwesome />,
        },
      ],
    },
    {
      label: "Tops",
      items: [
        {
          label: "Songs",
          mobileLabel: "Tops",
          link: "/top/songs",
          mobile: "tab",
          icon: <MusicNoteOutlined />,
          iconOn: <MusicNote />,
        },
        {
          label: "Artists",
          link: "/top/artists",
          mobile: "hidden",
          icon: <PersonOutlined />,
          iconOn: <Person />,
        },
        {
          label: "Albums",
          link: "/top/albums",
          mobile: "hidden",
          icon: <AlbumOutlined />,
          iconOn: <Album />,
        },
      ],
    },
    {
      label: "Radar",
      items: [
        {
          label: "Releases",
          link: "/releases",
          mobile: "tab",
          icon: <NewReleasesOutlined />,
          iconOn: <NewReleases />,
          restrict: "guest",
        },
        {
          label: "Concerts",
          link: "/concerts",
          mobile: "tab",
          icon: <EventOutlined />,
          iconOn: <Event />,
          restrict: "guest",
        },
      ],
    },
    affinityEnabled
      ? {
          label: "With people",
          items: [
            {
              label: "Affinity",
              link: "/collaborative/affinity",
              mobile: "more",
              icon: <PeopleOutlined />,
              iconOn: <People />,
              restrict: "guest",
            },
          ],
        }
      : undefined,
    {
      label: "Account",
      items: [
        {
          label: "Share this page",
          link: "/share",
          mobile: "more",
          section: "account",
          icon: <ShareOutlined />,
          iconOn: <Share />,
        },
        {
          label: "Settings",
          link: "/settings/account",
          mobile: "more",
          section: "account",
          icon: <SettingsOutlined />,
          iconOn: <Settings />,
        },
        {
          label: "Logout",
          link: "/logout",
          mobile: "more",
          section: "account",
          icon: <ExitToApp />,
          iconOn: <ExitToApp />,
        },
      ],
    },
  ];
  return categories.filter((c): c is SiderCategory => c !== undefined);
}

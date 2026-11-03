import { SettingsOutlined, SystemUpdateAlt } from "@mui/icons-material";
import {
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Tooltip,
} from "@mui/material";
import { useState } from "react";
import { CopyToClipboard } from "react-copy-to-clipboard";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";

import type { SiderLink } from "../../components/Layout/Sider/types";
import {
  selectUpdateAvailable,
  selectVersion,
} from "../../services/redux/modules/settings/selector";
import Avatar from "./Avatar";

import s from "./ProfileCard.module.css";

interface ProfileCardProps {
  username: string;
  avatarUrl?: string | null;
  accountLinks: SiderLink[];
  toCopy: string;
  onCopy: () => void;
}

/** Sider footer: who is signed in, the app version, and the account menu. */
export default function ProfileCard({
  username,
  avatarUrl,
  accountLinks,
  toCopy,
  onCopy,
}: ProfileCardProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const version = useSelector(selectVersion);
  const updateAvailable = useSelector(selectUpdateAvailable);
  const close = () => setAnchor(null);

  return (
    <div className={s.root}>
      <Avatar
        className={s.avatar}
        url={avatarUrl}
        initials={username.charAt(0).toUpperCase()}
      />
      <div className={s.texts}>
        <div className={s.name}>{username}</div>
        <div className={s.meta}>
          {version && <span>v{version}</span>}
          {updateAvailable && (
            <Tooltip title="An update is available">
              <a
                href="https://github.com/xinput/tunelore/releases"
                target="_blank"
                rel="noreferrer"
                className={s.update}
                aria-label="An update is available">
                <SystemUpdateAlt fontSize="inherit" />
              </a>
            </Tooltip>
          )}
        </div>
      </div>
      <IconButton
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(e) => setAnchor(e.currentTarget)}
        className={s.menuButton}>
        <SettingsOutlined fontSize="small" />
      </IconButton>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={close}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
        transformOrigin={{ vertical: "bottom", horizontal: "right" }}>
        {accountLinks.map((link) =>
          link.link === "/share" ? (
            <CopyToClipboard key={link.link} text={toCopy} onCopy={onCopy}>
              <MenuItem onClick={close}>
                <ListItemIcon>{link.icon}</ListItemIcon>
                {link.label}
              </MenuItem>
            </CopyToClipboard>
          ) : (
            <MenuItem
              key={link.link}
              component={Link}
              to={link.link}
              onClick={close}>
              <ListItemIcon>{link.icon}</ListItemIcon>
              {link.label}
            </MenuItem>
          ),
        )}
      </Menu>
    </div>
  );
}

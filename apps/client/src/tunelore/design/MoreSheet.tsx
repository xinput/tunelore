import { SwipeableDrawer } from "@mui/material";
import { Fragment } from "react";
import { CopyToClipboard } from "react-copy-to-clipboard";
import { Link } from "react-router-dom";

import type { SiderLink } from "../../components/Layout/Sider/types";
import { useShareCopy } from "./useShareCopy";

import s from "./MoreSheet.module.css";

interface MoreSheetProps {
  open: boolean;
  onClose: () => void;
  items: SiderLink[];
  username: string;
}

/** Mobile bottom sheet holding every page that is not in the tab bar. */
export default function MoreSheet({
  open,
  onClose,
  items,
  username,
}: MoreSheetProps) {
  const { toCopy, onCopy } = useShareCopy();
  const firstAccount = items.findIndex((i) => i.section === "account");

  return (
    <SwipeableDrawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      onOpen={() => {}}
      disableSwipeToOpen
      disableDiscovery
      slotProps={{ paper: { className: s.paper } }}>
      <div className={s.handle} aria-hidden />
      <div className={s.profile}>
        <div className={s.avatar} aria-hidden>
          {username.charAt(0).toUpperCase()}
        </div>
        <div className={s.name}>{username}</div>
      </div>
      <nav aria-label="More">
        {items.map((item, index) => (
          <Fragment key={item.link}>
            {index === firstAccount && index > 0 && (
              <div className={s.divider} />
            )}
            {item.link === "/share" ? (
              <CopyToClipboard
                text={toCopy}
                onCopy={() => {
                  onCopy();
                  onClose();
                }}>
                <button type="button" className={s.row}>
                  {item.icon}
                  {item.label}
                </button>
              </CopyToClipboard>
            ) : (
              <Link to={item.link} className={s.row} onClick={onClose}>
                {item.icon}
                {item.label}
              </Link>
            )}
          </Fragment>
        ))}
      </nav>
    </SwipeableDrawer>
  );
}

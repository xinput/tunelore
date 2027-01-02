import clsx from "clsx";
import React, { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useLocation } from "react-router-dom";

import { useLoadFailed } from "../../services/loads";
import { getVersion } from "../../services/redux/modules/settings/thunk";
import {
  selectPublicToken,
  selectUser,
} from "../../services/redux/modules/user/selector";
import { useAppDispatch } from "../../services/redux/tools";
import BottomNav from "../../tunelore/design/BottomNav";
import MobileTopBar from "../../tunelore/design/MobileTopBar";
import MoreSheet from "../../tunelore/design/MoreSheet";
import { splitNav } from "../../tunelore/design/nav";
import PullToRefresh from "../../tunelore/design/PullToRefresh";
import PushBanner from "../../tunelore/design/PushBanner";
import { useReleaseBadge } from "../../tunelore/design/useReleaseBadge";
import { usePushRecheck } from "../../tunelore/usePushRecheck";
import LoadError from "../LoadError";
import Text from "../Text";
import { LayoutContext } from "./LayoutContext";
import Sider from "./Sider";
import { useLinks } from "./Sider/useLinks";
import { useSider } from "./useSider";

import s from "./index.module.css";

interface LayoutProps {
  children: React.ReactNode;
}

const layoutContextValue = { closeDrawer: () => {} };

export default function Layout({ children }: LayoutProps) {
  const dispatch = useAppDispatch();
  const [moreOpen, setMoreOpen] = useState(false);
  const { siderAllowed, siderIsDrawer } = useSider();
  const { pathname } = useLocation();
  const user = useSelector(selectUser);
  const publicToken = useSelector(selectPublicToken);
  const links = useLinks();
  const loadFailed = useLoadFailed();
  const isGuest = user?.isGuest ?? true;
  const releaseBadge = useReleaseBadge(isGuest);
  // Guests and shared-link viewers have no account to register a device
  // against, so they are never checked and never prompted.
  const push = usePushRecheck(!isGuest && !publicToken);

  const mobileNav = Boolean(siderAllowed && siderIsDrawer && user);
  const { tabs, more } = splitNav(links, isGuest);

  useEffect(() => {
    dispatch(getVersion());
  }, [dispatch]);

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  return (
    <LayoutContext.Provider value={layoutContextValue}>
      <div className={s.root}>
        <section className={s.sider}>
          {siderAllowed && !siderIsDrawer && (
            <Sider releaseBadge={releaseBadge} />
          )}
        </section>
        <section
          className={clsx({
            [s.content]: true,
            [s.contentdrawer]: siderAllowed && !siderIsDrawer,
            [s.contentmobile]: mobileNav,
          })}>
          {mobileNav && <MobileTopBar />}
          <PullToRefresh />
          {publicToken && (
            <div className={s.publictoken}>
              <Text size="normal">You are viewing as guest</Text>
            </div>
          )}
          <PushBanner
            show={push.showBanner}
            onTurnOn={() => void push.turnOn()}
            onNotNow={() => void push.notNow()}
          />
          {loadFailed && <LoadError text="Some data could not be loaded." />}
          {children}
        </section>
        {mobileNav && user && (
          <>
            <BottomNav
              tabs={tabs}
              badge={releaseBadge}
              moreOpen={moreOpen}
              onMore={() => setMoreOpen((open) => !open)}
            />
            <MoreSheet
              open={moreOpen}
              onClose={() => setMoreOpen(false)}
              items={more}
              username={user.username}
              avatarUrl={user.avatarUrl}
            />
          </>
        )}
      </div>
    </LayoutContext.Provider>
  );
}

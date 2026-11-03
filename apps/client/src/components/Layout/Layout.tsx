import React, { useEffect, useState } from "react";
import clsx from "clsx";
import { useSelector } from "react-redux";
import { useLocation } from "react-router-dom";
import {
  selectPublicToken,
  selectUser,
} from "../../services/redux/modules/user/selector";
import { getVersion } from "../../services/redux/modules/settings/thunk";
import { useAppDispatch } from "../../services/redux/tools";
import BottomNav from "../../tunelore/design/BottomNav";
import MobileTopBar from "../../tunelore/design/MobileTopBar";
import PullToRefresh from "../../tunelore/design/PullToRefresh";
import MoreSheet from "../../tunelore/design/MoreSheet";
import { splitNav } from "../../tunelore/design/nav";
import { useReleaseBadge } from "../../tunelore/design/useReleaseBadge";
import Text from "../Text";
import s from "./index.module.css";
import Sider from "./Sider";
import { useLinks } from "./Sider/useLinks";
import { LayoutContext } from "./LayoutContext";
import { useSider } from "./useSider";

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
  const isGuest = user?.isGuest ?? true;
  const releaseBadge = useReleaseBadge(isGuest);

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
          {siderAllowed && !siderIsDrawer && <Sider releaseBadge={releaseBadge} />}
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

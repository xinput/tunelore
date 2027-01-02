import { Checkbox } from "@mui/material";
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";

import { useNavigate } from "../../../services/hooks/useNavigate";
import { selectUser } from "../../../services/redux/modules/user/selector";
import { LocalStorage, REMEMBER_ME_KEY } from "../../../services/storage";
import { getSpotifyLogUrl } from "../../../services/tools";
import { usePageTitle } from "../../../tunelore/design/usePageTitle";
import { leaveTo } from "../../../tunelore/session";

import s from "./Login.module.css";

// Served from public/, so set inline: the CSS bundler would try to resolve it.
const BACKGROUND =
  'image-set(url("/brand/background.webp") type("image/webp"), url("/brand/background.png") type("image/png"))';

export default function Login() {
  usePageTitle("Log in");
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const [rememberMe, setRememberMe] = useState(
    LocalStorage.get(REMEMBER_ME_KEY) === "true",
  );

  useEffect(() => {
    if (user) {
      navigate("/");
    } else if (LocalStorage.get(REMEMBER_ME_KEY) === "true") {
      leaveTo(getSpotifyLogUrl());
    }
  }, [navigate, user]);

  const handleRememberMeClick = async () => {
    const newRememberMe = !rememberMe;
    setRememberMe(newRememberMe);
    if (newRememberMe) {
      LocalStorage.set(REMEMBER_ME_KEY, "true");
    } else {
      LocalStorage.delete(REMEMBER_ME_KEY);
    }
  };

  return (
    <main className={s.root} style={{ backgroundImage: BACKGROUND }}>
      <div className={s.card}>
        <img
          src="/tunelore-splash-login.png"
          alt="Tunelore"
          className={s.splash}
        />
        <div className={s.body}>
          <div>
            <h1 className={s.title}>Welcome back</h1>
            <p className={s.lead}>
              Your listening history, new releases from artists you follow, and
              concerts near you.
            </p>
          </div>
          <a className={s.login} href={getSpotifyLogUrl()}>
            Log in with Spotify
          </a>
          <label className={s.remember}>
            <Checkbox
              checked={rememberMe}
              onChange={handleRememberMeClick}
              disableRipple
              classes={{ root: s.check }}
            />
            Remember me
          </label>
          <div className={s.tagline}>
            YOUR MUSIC. YOUR ARTISTS. ALWAYS IN TUNE.
          </div>
        </div>
      </div>
    </main>
  );
}

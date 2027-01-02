import { ThemeProvider } from "@mui/system";
import { useEffect } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";

import Layout from "./components/Layout";
import Message from "./components/Message";
import PlaylistDialog from "./components/PlaylistDialog";
import PrivateRoute from "./components/PrivateRoute";
import Wrapper from "./components/Wrapper";
import Login from "./scenes/Account/Login";
import AlbumStats from "./scenes/AlbumStats";
import AllStats from "./scenes/AllStats";
import ArtistStats from "./scenes/ArtistStats";
import Benchmarks from "./scenes/Benchmarks";
import Affinity from "./scenes/Collaborative/Affinity";
import CollaborativeAlbums from "./scenes/Collaborative/Affinity/Albums";
import CollaborativeArtists from "./scenes/Collaborative/Affinity/Artists";
import CollaborativeSongs from "./scenes/Collaborative/Affinity/Songs";
import ApiEndpointSetToFronted from "./scenes/Error/ApiEndpointSetToFronted";
import NotFound from "./scenes/Error/NotFound";
import RegistrationsDisabled from "./scenes/Error/RegistrationsDisabled";
import Home from "./scenes/Home";
import Logout from "./scenes/Logout";
import LongestSessions from "./scenes/LongestSessions";
import Settings from "./scenes/Settings";
import Albums from "./scenes/Tops/Albums";
import Artists from "./scenes/Tops/Artists";
import Songs from "./scenes/Tops/Songs";
import TrackStats from "./scenes/TrackStats";
import { useDetectPointerType } from "./services/pointer";
import { ShortcutsContextProvider } from "./services/shortcuts";
import { useTheme } from "./services/theme";
import ConcertDetailPage from "./tunelore/concerts/ConcertDetailPage";
import ConcertsPage from "./tunelore/concerts/ConcertsPage";
import ManualConcertPage from "./tunelore/concerts/ManualConcertPage";
import ReleasesPage from "./tunelore/releases/ReleasesPage";
import ShareSongDialog from "./tunelore/shareSong/ShareSongDialog";
import SpotifyBusy from "./tunelore/SpotifyBusy";
import SpotifyHandoff from "./tunelore/SpotifyHandoff";
import WrappedPage from "./tunelore/wrapped/WrappedPage";

import "./App.css";

function App() {
  const theme = useTheme();

  useDetectPointerType();

  useEffect(() => {
    document.body.setAttribute("class", "dark-vars");
  }, []);

  return (
    <ShortcutsContextProvider>
      <ThemeProvider theme={theme}>
        <div className="app">
          <BrowserRouter>
            <Wrapper />
            <Message />
            <PlaylistDialog />
            <SpotifyHandoff />
            <ShareSongDialog />
            <Layout>
              <Routes>
                <Route
                  path="/"
                  element={
                    <PrivateRoute>
                      <Home />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/sessions"
                  element={
                    <PrivateRoute>
                      <LongestSessions />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/all"
                  element={
                    <PrivateRoute>
                      <AllStats />
                    </PrivateRoute>
                  }
                />
                <Route path="logout" element={<Logout />} />
                <Route path="login" element={<Login />} />
                <Route
                  path="/registrations-disabled"
                  element={<RegistrationsDisabled />}
                />
                <Route path="/spotify-busy" element={<SpotifyBusy />} />
                <Route
                  path="/oauth/spotify" // Error page when someone accidentally configures their API_ENDPOINT to point to the frontend instead of the backend
                  element={<ApiEndpointSetToFronted />}
                />
                <Route
                  path="/top/songs"
                  element={
                    <PrivateRoute>
                      <Songs />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/top/albums"
                  element={
                    <PrivateRoute>
                      <Albums />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/top/artists"
                  element={
                    <PrivateRoute>
                      <Artists />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/collaborative/affinity"
                  element={
                    <PrivateRoute>
                      <Affinity />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/collaborative/top/songs/:mode"
                  element={
                    <PrivateRoute>
                      <CollaborativeSongs />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/collaborative/top/albums/:mode"
                  element={
                    <PrivateRoute>
                      <CollaborativeAlbums />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/collaborative/top/artists/:mode"
                  element={
                    <PrivateRoute>
                      <CollaborativeArtists />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/artist/:id"
                  element={
                    <PrivateRoute>
                      <ArtistStats />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/album/:id"
                  element={
                    <PrivateRoute>
                      <AlbumStats />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/song/:id"
                  element={
                    <PrivateRoute>
                      <TrackStats />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/settings/*"
                  element={
                    <PrivateRoute>
                      <Settings />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/releases"
                  element={
                    <PrivateRoute>
                      <ReleasesPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/concerts"
                  element={
                    <PrivateRoute>
                      <ConcertsPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/concerts/new"
                  element={
                    <PrivateRoute>
                      <ManualConcertPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/concerts/:key"
                  element={
                    <PrivateRoute>
                      <ConcertDetailPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/wrapped"
                  element={
                    <PrivateRoute>
                      <WrappedPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/wrapped/:year"
                  element={
                    <PrivateRoute>
                      <WrappedPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/benchmarks"
                  element={
                    <PrivateRoute>
                      <Benchmarks />
                    </PrivateRoute>
                  }
                />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Layout>
          </BrowserRouter>
        </div>
      </ThemeProvider>
    </ShortcutsContextProvider>
  );
}

export default App;

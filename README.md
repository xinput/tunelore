# Tunelore

**Tunelore** is a self-hosted companion for your Spotify account. It keeps a full record of what you listen to, tells you when artists you care about release new music, finds their concerts near you, and keeps a diary of the shows you went to.

It runs as three containers (server, web app, MongoDB) and is built for a small group: you, your family or your friends, each with their own Spotify login.

![Home dashboard with listening statistics](docs/screenshots/home.png)

## Why

- **Spotify forgets your history.** The API only exposes your last 50 plays. Long-term statistics need a service that records every play.
- **New music is easy to miss.** Spotify has no reliable "new releases from artists you follow" feed, and concert announcements get lost.
- **Your listening already knows what you care about.** Tunelore watches the artists you follow *and* the artists you play a lot, so release and concert alerts match your real taste.

Tunelore started as a fork of [your_spotify](https://github.com/Yooooomi/your_spotify) by Yooooomi, merged with Spotinews, a small release and concert radar. It is now developed on its own; see [Credits](#credits-and-license).

## Screenshots

All screenshots use a demo account with made-up artists, releases and venues.

| Releases | Concerts near you |
| --- | --- |
| ![Feed of new releases with Followed and play-count badges](docs/screenshots/releases.png) | ![Upcoming concerts near you, with distance](docs/screenshots/concerts.png) |

| My concerts | Concert page |
| --- | --- |
| ![Upcoming and past concerts you track](docs/screenshots/my-concerts.png) | ![Concert page with rating, notes and setlist](docs/screenshots/concert-detail.png) |

| Artist page | Top artists |
| --- | --- |
| ![Artist page with plays, rank and top songs](docs/screenshots/artist.png) | ![Top artists of the last 30 days](docs/screenshots/top-artists.png) |

| Song page | Wrapped |
| --- | --- |
| ![Song page with background, credits and lyrics](docs/screenshots/song.png) | ![Wrapped story slide with the top artist of the year](docs/screenshots/wrapped.png) |

| Radar settings | Health (admins) |
| --- | --- |
| ![Settings for the weekly playlist, alert scope and notifications](docs/screenshots/settings-radar.png) | ![Admin health card with job and polling status](docs/screenshots/health.png) |

| Login | |
| --- | --- |
| ![Login page](docs/screenshots/login.png) | |

On phones, Tunelore uses a bottom tab bar and can be installed to the home screen.

<p>
  <img src="docs/screenshots/mobile-home.png" alt="Home on a phone" width="250">
  <img src="docs/screenshots/mobile-releases.png" alt="Releases on a phone" width="250">
  <img src="docs/screenshots/mobile-concert.png" alt="Concert page on a phone" width="250">
  <img src="docs/screenshots/mobile-song.png" alt="Song credits and lyrics on a phone" width="250">
</p>

## Features

### Listening statistics

- Records every play by polling Spotify's "recently played" endpoint: every 2 minutes while you listen, every 10 minutes otherwise. No play is lost, since the endpoint keeps your last 50.
- Imports your past history from a Spotify privacy data export, including the extended streaming history.
- Home dashboard with songs, minutes and artists (with the change against the previous period), highlights, top songs, time listened, listening by hour of day, upcoming concerts and recent plays.
- Period pills on every page: Today, Last 7 days, Last 30 days, This year, All time and custom dates.
- Top songs, artists and albums; detail pages for each artist, song and album with plays, rank, top months and recent plays. If you saw an artist or heard a song live, the page says so ("Seen live 2×").
- Song pages show the lyrics ([LRCLIB](https://lrclib.net)), the credits: who wrote, produced and played on the song ([MusicBrainz](https://musicbrainz.org)), and a short background text (Wikipedia, or Last.fm when a key is set). The server looks them up once per song and caches them. Share a song as an image, like concerts and Wrapped.
- Longest listening sessions and an "All stats" page.
- Hide an artist from your statistics (blacklist), for example a podcast or white noise.
- **Wrapped:** your year in music as a full-screen story in chapters: your first song of the year, minutes listened, a musical-age quiz, genres, your top three songs with a fact each, albums, flip cards for your top artists, your music spot, and a time machine back through earlier years. Any year, any time. Share a slide as an Instagram Story image or save the year's top 50 as a playlist.
- **Affinity:** compare the taste of several users and save the shared favourites as a playlist ("Tunelore Alex x Ben").
- Read-only sharing of your stats through a public link.

### Radar: new releases

- Watches the artists you follow plus the artists you play at least *N* times in *D* days (default 20 plays in 180 days).
- Releases page with album, single and EP filters, why each release is listed ("You follow them", "You played them 127×"), and a NEW marker for the last 7 days.
- Release checks run at fixed local hours (every 6, 12, 24, 48, 72 or 168 hours, counted from 06:00).
- **Weekly playlist** (optional): a private "Tunelore Weekly" playlist, rebuilt once a week from new releases, your top tracks of the week and recommendations from Last.fm and Deezer similar artists. Settings lists the artists recommended in the last build, and you can ignore any of them.

### Radar: concerts near you

- Finds upcoming shows of your artists within a radius around a location you choose. Eventim is the main source; Ticketmaster and JamBase are optional fallbacks.
- Groups shows that share a venue and date (festivals), removes duplicates, and offers ticket links and calendar export (`.ics`).
- "Not this artist" hides a wrong match.
- Artist pages show the artist's latest releases and upcoming concerts. "Ignore artist" in the artist menu ends release and concert alerts for that artist; their statistics stay (undo in Settings → Radar).

### Concert diary

- Track a show with "I'm going", or search Eventim (upcoming) and [setlist.fm](https://www.setlist.fm) (past), or add it by hand. A bookmarklet (Settings → Concerts) fills the form from a concertarchives.org concert page. Your next show sits on top with a countdown, and the home page asks "Did you go?" after a planned show.
- Each concert has a poster, lineup, status (Planning or Went), rating, notes and setlists, fetched from setlist.fm in the days after the show. "Didn't go" removes the concert from My concerts. Festivals show setlists by day and stage.
- Concert stats: concerts per year, top artists, venues and cities, and the songs you heard live most often.
- Share a concert as an Instagram Story image ("I'm going" with a countdown, or "I was there" with your rating and setlist), optionally with your listening stats for the act and the songs they have been playing lately.
- Import your setlist.fm "I was there" list, once or every night.

### Notifications

- Web Push to every device where you enable it, and/or [ntfy](https://ntfy.sh) with your own server and topic.
- One notification per new release or concert; a summary when more than 5 arrive at once. The first sync is silent.

### Health (admins)

Settings → Admin → Health shows the last run of every scheduled job and each user's play polling, Spotify request counts by job and endpoint, and whether Spotify currently blocks Tunelore after a rate limit, including which request caused it. Admins get a push and ntfy alert when a job keeps failing, and a second one when it works again.

## Self-hosting with Docker Compose

You need a machine with Docker and Docker Compose, and a Spotify account. The images are built for `linux/amd64`. MongoDB 5 and later need a CPU with AVX.

### 1. Create a Spotify app

Tunelore talks to Spotify through your own Spotify app. It is free.

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and log in with your Spotify account. Accept the developer terms if asked.
2. Click **Create app** and fill in:
   - **App name** and **App description:** anything, for example "Tunelore".
   - **Redirect URI:** your future server URL followed by `/oauth/spotify/callback`. For a local test that is `http://127.0.0.1:8080/oauth/spotify/callback`; behind a domain it is, for example, `https://tunelore-api.example.com/oauth/spotify/callback`. Click **Add**.
   - **Which API/SDKs are you planning to use?** Tick **Web API**.
3. Accept the terms and click **Save**.
4. Open the app's **Settings**. Copy the **Client ID**, then click **View client secret** and copy the **Client secret**.
5. Open **User Management** and add the name and Spotify e-mail address of every person who will log in, including yourself.

Notes:

- Spotify accepts plain `http` redirect URIs only for loopback addresses such as `127.0.0.1`, never for `localhost`. Any other host needs `https`.
- The redirect URI must match `API_ENDPOINT` exactly, including the scheme and port. A mismatch shows "INVALID_CLIENT: Invalid redirect URI" at login.
- New Spotify apps run in development mode, which allows only a few users (5 at the time of writing) that you add under User Management. That is enough for Tunelore, which is meant for small groups.

### 2. Start Tunelore

Download [`docker-compose.yml`](docker-compose.yml) and [`.env.example`](.env.example) into an empty folder, or clone this repository:

```sh
git clone https://github.com/xinput/tunelore.git
cd tunelore
cp .env.example .env
```

Edit `.env`:

```sh
API_ENDPOINT=http://127.0.0.1:8080
CLIENT_ENDPOINT=http://127.0.0.1:3000
SPOTIFY_PUBLIC=<your client ID>
SPOTIFY_SECRET=<your client secret>
TZ=Europe/Berlin
```

Start it:

```sh
docker compose up -d
```

Open `http://127.0.0.1:3000` and click **Log in with Spotify**. The first account that logs in becomes the admin.

MongoDB stores its data in `./tunelore_db`. Uploaded import files live in the `imports` volume until their import is done.

### 3. Put it behind a domain (optional)

To use Tunelore from other devices, put the server and the web app behind a reverse proxy with HTTPS, on two hostnames such as `tunelore-api.example.com` (port 8080) and `tunelore.example.com` (port 3000). Then:

1. Set `API_ENDPOINT=https://tunelore-api.example.com` and `CLIENT_ENDPOINT=https://tunelore.example.com` in `.env`.
2. Add `https://tunelore-api.example.com/oauth/spotify/callback` as a redirect URI in your Spotify app.
3. Run `docker compose up -d` again.

A minimal [Caddy](https://caddyserver.com) config:

```
tunelore.example.com {
  reverse_proxy 127.0.0.1:3000
}
tunelore-api.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

The server trusts proxies on private networks by default (`TRUST_PROXY`), so the login cookie gets the `Secure` flag behind HTTPS. Web Push needs HTTPS; on iPhone it also needs Tunelore added to the home screen (Share → Add to Home Screen).

### 4. First steps in the app

- **Settings → Radar:** set your location and radius for concerts, turn notifications on, and pick the release check interval.
- **Settings → Account → Import:** upload your [Spotify data export](https://www.spotify.com/account/privacy/) to fill in your past history. Plays of tracks Tunelore does not know yet are looked up over the following hours, within `IMPORT_SPOTIFY_REQUESTS_PER_DAY`.
- **Settings → Concerts:** add your setlist.fm username to import the concerts you went to (needs `SETLISTFM_API_KEY`).
- **Settings → Admin:** allow or block new registrations, and check Health.

### Update

```sh
docker compose pull
docker compose up -d
```

Every push to `main` that passes CI is released as a new version and published as the `latest` image, plus the version tag of that build (`v0.1.110` at the time of writing). Pin a version tag in `docker-compose.yml` if you prefer to update on your own schedule.

### Back up

```sh
docker compose exec mongo mongodump --archive --db tunelore > tunelore-$(date +%F).archive
```

Restore with `docker compose exec -T mongo mongorestore --archive --drop < tunelore-<date>.archive`.

### Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `API_ENDPOINT`, `CLIENT_ENDPOINT` | yes | Public URLs of the server and the web app. |
| `SPOTIFY_PUBLIC`, `SPOTIFY_SECRET` | yes | Client ID and secret of your Spotify app. Register `<API_ENDPOINT>/oauth/spotify/callback` as its redirect URI. |
| `MONGO_ENDPOINT` | yes | `mongodb://mongo:27017/tunelore` (set in the compose file). |
| `TZ` | no | Server timezone, for example `Europe/Berlin`. Release and concert checks and the weekly playlist run at local hours in this zone. Default `UTC`. |
| `TIMEZONE` | no | Timezone for statistics when a user has not set one. The compose file uses `TZ`. |
| `SETLISTFM_API_KEY` (or `SETLISTFM_API_KEY_FILE`) | no | [setlist.fm API key](https://www.setlist.fm/settings/api) (non-commercial use). Past concerts, setlists and the setlist.fm import. |
| `LASTFM_API_KEY` | no | [Last.fm API key](https://www.last.fm/api/account/create). Adds Last.fm similar artists to the weekly playlist recommendations, and Last.fm's track text as the song background when Wikipedia has none. Deezer works without a key. |
| `TICKETMASTER_API_KEY`, `JAMBASE_API_KEY` | no | Fallback concert providers, used only when Eventim fails. Eventim needs no key. |
| `DEGOOG_URL` | no | Base URL of a degoog instance. Enables the poster image search. Without it, posters come from Eventim, Deezer or your uploads. |
| `EVENTS_DEFAULT_RADIUS_KM` | no | Default concert radius for new users. Default `65`. |
| `IMPORT_SPOTIFY_REQUESTS_PER_DAY` | no | Spotify requests per day that history imports may use to look up unknown tracks (1/24 of it per hour). Default `2000`. |
| `IMPORT_DIR` | no | Folder for uploaded import files. The image uses `/app/data/imports`; keep the volume so a container recreate does not lose a running import. |
| `CORS` | no | Allowed origins, comma separated. Default: the origin of `CLIENT_ENDPOINT`. |
| `COOKIE_VALIDITY_MS` | no | Login lifetime as a timespan such as `30d` or `12h`. Default `30d`. It is renewed while you use the app. The unit is required: a bare number is read as milliseconds, so `86400` is 86.4 seconds, and such a value is refused in favour of the default. |
| `TRUST_PROXY` | no | Express [`trust proxy`](https://expressjs.com/en/guide/behind-proxies.html) setting. Default `loopback, linklocal, uniquelocal`. |
| `MAX_IMPORT_CACHE_SIZE` | no | Cache size for history imports. Default `100000`. |
| `MONGO_NO_ADMIN_RIGHTS` | no | Set to `true` when the MongoDB user has no admin rights. |
| `PROMETHEUS_USERNAME`, `PROMETHEUS_PASSWORD` | no | Enable the Prometheus metrics endpoint with basic auth. |
| `LOG_LEVEL` | no | `debug`, `info`, `warn` or `error`. Default `info`. |
| `PORT` | no | Server port. Default `8080`. |

Web Push (VAPID) keys are generated on first use and stored in the database. ntfy, the location, check intervals and the weekly playlist are set per user in the app.

### Troubleshooting

- **"INVALID_CLIENT: Invalid redirect URI"** at login: the redirect URI in the Spotify dashboard does not match `<API_ENDPOINT>/oauth/spotify/callback` exactly.
- **"User not registered in the Developer Dashboard"** (HTTP 403): add that person's Spotify e-mail under User Management in your Spotify app.
- **The web app says it can't reach the server:** `API_ENDPOINT` must be reachable from the browser, not only from inside Docker.
- **Spotify rate limit:** Settings → Admin → Health shows when Spotify blocks Tunelore, until when, and which request caused it. Polling and jobs pause and resume on their own.
- **Logs:** `docker compose logs -f server`.

## Development

Tunelore is a pnpm monorepo: `apps/server` (Express, TypeScript, MongoDB), `apps/client` (React, MUI, rsbuild), `apps/shared` (types used by both) and `apps/dev` (lint and format config).

```sh
corepack enable
pnpm install
docker compose -f docker-compose-dev.yml up --build
```

The dev compose file builds both apps with live reload and needs `SPOTIFY_PUBLIC` and `SPOTIFY_SECRET` in its environment (for example in a `docker-compose-personal.yml` override, see `dev.sh`).

Checks, the same as CI:

```sh
pnpm --filter @tunelore/server typecheck
pnpm --filter @tunelore/client typecheck
pnpm --filter @tunelore/server test
pnpm --filter @tunelore/client test
pnpm --filter @tunelore/client build
# in apps/server and apps/client:
pnpm exec oxlint -c ../dev/.oxlintrc.json . && pnpm exec oxfmt -c ../dev/.oxfmtrc.json --check .
```

Server tests start an in-memory MongoDB, so no database is needed.

## Credits and license

Tunelore is a fork of [your_spotify](https://github.com/Yooooomi/your_spotify) by [Yooooomi](https://github.com/Yooooomi) and its contributors, who built the listening statistics this project grew from. Thank you! Release and concert tracking come from Spotinews, a small personal app merged into Tunelore.

Like your_spotify, Tunelore is licensed under the [GNU GPL v3.0](LICENSE).

Tunelore is not affiliated with or endorsed by Spotify. Concert data comes from Eventim, setlist.fm, Ticketmaster and JamBase, artist data from Deezer and Last.fm, and song lyrics, credits and background from LRCLIB, MusicBrainz, Wikidata, Wikipedia and Last.fm; their terms apply.

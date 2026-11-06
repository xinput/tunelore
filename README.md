# Tunelore

**Tunelore** is a self-hosted companion for your Spotify account. It keeps a full record of what you listen to, tells you when artists you care about release new music, and alerts you when they play near you.

## Why

Two gaps led to Tunelore:

- **Spotify forgets your history.** The API only exposes the last 50 played tracks. Long-term statistics need a service that records every play.
- **Spotify dropped the "new releases from artists you follow" feed.** Release radar playlists are hit and miss. Concert announcements are easy to miss.

[your_spotify](https://github.com/Yooooomi/your_spotify) solves the first gap. Spotinews, a small personal app, solves the second. Tunelore merges both behind one login. Each side also makes the other better: listening history shows which artists matter to you, and that drives which releases and concerts you hear about.

## Screenshots

The screenshots use made-up artists, releases and venues.

| Home | Releases |
| --- | --- |
| ![Home dashboard with listening statistics](docs/screenshots/home.png) | ![Feed of new releases with Followed and play-count badges](docs/screenshots/releases.png) |

| Concerts | Radar settings |
| --- | --- |
| ![List of upcoming concerts near you](docs/screenshots/concerts.png) | ![Radar settings for notifications, alert scope and concerts](docs/screenshots/radar-settings.png) |

On phones, Tunelore uses a bottom tab bar and can be installed to the home screen.

<p>
  <img src="docs/screenshots/mobile-home.png" alt="Home on a phone" width="250">
  <img src="docs/screenshots/mobile-releases.png" alt="Releases on a phone" width="250">
  <img src="docs/screenshots/mobile-event.png" alt="Concert details on a phone" width="250">
</p>

<p><img src="docs/screenshots/login.png" alt="Login page" width="600"></p>

## Features

### Listening statistics (from your_spotify)

- Records every play by polling Spotify's recently played endpoint: every 2 minutes while you listen (a play in the last 30 minutes), every 10 minutes otherwise. The endpoint keeps your last 50 plays, so the slower polling loses none.
- Imports past history from a Spotify privacy data export, including the full extended history.
- Period pills on every statistics page: Today, Last 7 days, Last 30 days, This year, All time and Custom… (pick your own dates). "Last 7 days" and "Last 30 days" are rolling: they always end now, so they are never empty at the start of a week or month. On phones the pills scroll sideways in one row.
- Home dashboard: tiles for songs, time and artists listened, each with the change against the previous period (for example "+12%"); a Highlights card with your top artist, song and album; a Top songs card; time listened over the period, listening by hour of day, upcoming concerts and your recent history.
- Tops pages for songs, artists and albums, switched with a Songs / Artists / Albums control. Rows show the rank (top 3 in teal), plays and time.
- Detail pages for each artist, song and album: a large cover with title, links and "Open in Spotify" (plus "Share" on songs), then tiles for plays and rank. If you saw the artist or heard the song at a concert, a gold "Seen live 2×" or "Heard live 2×" tile jumps to the list of those concerts (with "Opener", "Encore" or "Song 4 of 17" on song pages). Below follow song and album lists, top months as bars and recent plays.
- Longest listening sessions, one card per session (for example "5 h 45 min · 86 songs · 14:02 – 19:47") with the covers of the artists you played, and an "All stats" page.
- Multi-user, with an "Affinity" view that compares the taste of several users.
- Read-only sharing of your stats through a public link.
- Settings for timezone, date format, dark mode, play count versus duration, and an artist blacklist.

### Radar: new releases (from Spotinews)

- Watches your followed artists and the artists you play often (see alert scope below), and detects new albums, singles and EPs.
- Releases page with filters (album, single, EP; followed, played) and sort pills (newest, most played). Each row shows the release date, the artist, why it is listed (followed and/or your play count), the cover with its type, and a NEW marker for releases from the last 7 days.
- Tap a release to open it in Spotify (on iPhone, in the Spotify app).
- The Releases tab shows a badge with the number of new releases.

### Radar: concerts (from Spotinews)

- Finds upcoming shows for your artists within a radius around a location you choose.
- Uses Eventim as the primary source. Ticketmaster and JamBase are optional fallbacks, used only when Eventim fails.
- Removes duplicate events and groups shows that share a venue and date, for example festivals.
- Concerts → Near you lists the shows with a date block, the title (up to two lines), venue, city and distance, and the poster; a check marks shows you are going to. Sort pills: Soonest, Most played. A tap opens the details sheet with ticket links and calendar export (`.ics`).
- "Not this artist" in the details sheet hides a wrong match. Hidden concerts can be restored in Settings → Radar.
- The artist page shows that artist's latest releases and upcoming concerts.

### Concert tracking (moved from Medialore)

- **My concerts:** track a concert with "I'm going" on a discovered show, or search Eventim (upcoming) and setlist.fm (past) under Concerts → My concerts. The search is limited to your Radar area; the "Near you" chip turns that off. The "Upcoming" and "Past" pills switch between shows still to come and shows you went to; your next show sits on top as a large card.
- **Detail page:** poster, lineup, status (Planning, Went, Dropped), rating and notes, calendar export, and setlists. Festivals show setlists by day and stage; "Not part of this event" hides a stage that does not belong.
- **Setlists:** fetched from [setlist.fm](https://www.setlist.fm) 1, 3, 7, 14 and 30 days after the show (nightly at 04:00), or with "Refresh setlist".
- **Posters:** the Eventim image is stored when you track a show. Shows without one get a poster from the image search of your degoog instance, or the headliner's Deezer picture (nightly at 04:30). "Find poster" lets you pick one or upload your own. Posters are stored in MongoDB, so no extra volume is needed.
- **Updates:** the concert sync keeps date, time and venue of upcoming Eventim shows current and marks shows Eventim drops as "Not on Eventim anymore".
- **Share:** "Share" on a concert (detail page, or the next-show card) makes an image for Instagram Stories. Before the show it is "I'm going" with the poster and a countdown ("38 days to go", with a bar in the last week); after it, "I was there" with your rating, the first songs of the setlist (can be turned off) and the concert number ("Concert #42"). The whole poster is shown, whatever its shape.
- **Stats (Concerts → Stats):** number of concerts and songs heard live, top artists, the songs you heard most, concerts per year, top venues and cities. Artists and songs in your Spotify library link to their pages.
- **Imports (Settings → Concerts):** your setlist.fm "I was there" list (once or every night), and the concert export of Medialore.
- The home page shows your next concerts first and asks "Did you go?" after a planned show.

### Notifications

- Web Push to every device where you enable it, and/or [ntfy](https://ntfy.sh) with your own server URL and topic.
  Only an admin can use an ntfy server on a private network (LAN, Docker, localhost); other users need a public one.
- One notification per new release (title only, for example "New single: Artist – Title") and per new concert (artist, city, date and venue). A tap opens the release in Spotify or the concert's ticket page.
- When more than 5 items arrive at once, Tunelore sends one summary notification instead.
- The first sync is silent: it records what already exists without sending alerts.
- Separate switches for release and concert notifications, and a "Send test notification" button.

### Health (admins)

Settings → Admin → Health shows whether Spotify currently blocks Tunelore after a rate limit, how many Spotify requests went out in the last hour and 24 hours (and how many of them were imports), the last run of each scheduled job, and each user's play polling with the last error. Admins also get a web push and ntfy alert when a job fails twice in a row or a user's polling fails three times in a row (for example after an expired Spotify login), and a second one when it works again. Rate-limit failures do not count, since they hit every user at once: while Spotify blocks Tunelore, the jobs and polls that need Spotify show as paused (amber), and polling skips its turn instead of retrying. The card names the request that caused the block (endpoint, the job that sent it, when, and how long Spotify asked to wait) and counts requests by job and endpoint since the last restart. A block and its cause are kept across a restart, so a redeploy does not ask Spotify again while it lasts.

### Radar settings

Settings are split into sections you pick with the pills at the top (Account, Statistics, Radar, Concerts, …). Settings → Radar holds all Tunelore options for your account:

- **Notifications:** release and concert switches, ntfy URL and topic, push on this device, test notification.
- **Alert scope:** artists you play at least *N* times (default 20) within the last *D* days (default 180) are watched like followed artists. The release check interval (6 hours to 1 week, default 24 hours) and a "Sync now" button. Release checks run at fixed local hours counted from 06:00 (server `TZ`): every 6 hours at 00:00, 06:00, 12:00 and 18:00, every 12 hours at 06:00 and 18:00, and longer intervals at 06:00 on the due day. A failed check is retried every hour until it succeeds. Concert checks use the same hours, 30 minutes later.
- **Concerts:** latitude and longitude (or "Use my location"), radius in km, concert check interval (default 24 hours) and the fallback providers switch.
- **Hidden concerts:** concerts hidden with "Not this artist", with restore.
- **Weekly playlist:** on/off, track counts, weekday and hour, "Rebuild now", and "Recommended last build", which opens a sheet listing the artists the last build recommended, each with an "Ignore" button.
- **Ignored artists:** an "Add artist" search (Spotify) to ignore any artist, plus artists ignored with "Ignore artist" (artist menu) or "Ignore" (recommended artists sheet), with "Stop ignoring". An ignored artist gets no release or concert alerts and is never recommended; its listening stats stay.

### Weekly playlist

- A private Spotify playlist, "Tunelore Weekly", replaced once a week (off by default; turn it on in Settings → Radar). The playlist keeps its ID, so the link stays the same. It gets a "Weekly Radar" cover; uploading it needs the `ugc-image-upload` Spotify permission, so users who logged in before v0.1.22 use Settings → Account → "Relog" once.
- Order: new releases of your Radar artists from the last 7 days, your top tracks of the week, then recommendations, then forgotten favourites as a fallback.
- Recommendations blend two sources: [Last.fm](https://www.last.fm) similar artists (needs `LASTFM_API_KEY`) and Deezer related artists (no key needed). Your top 15 artists of the last 28 days are the seeds, weighted by how often you play them; artists both sources suggest score higher.
- Artists and tracks are drawn at random by score, so every build is different while the strongest matches stay the most likely.
- Recommendations skip artists you already know well (at or above the alert scope threshold), blacklisted and ignored artists, and tracks you played in the last 90 days.

### Affinity playlist

- On the Affinity song result, "Save as Tunelore playlist" creates a private Spotify playlist named after the users, for example "Tunelore Anna x Ben" (five or more users: "Tunelore Anna x Ben +3"). It gets a fixed "Affinity Match" cover.
- Tunelore keeps one playlist per set of users. Saving the same users again, in any order, updates that playlist: the tracks are replaced and the link stays the same. Mode, period and track count are taken from the current selection.
- Preset periods ("This month", "This year", …) are recalculated on each update; custom dates stay fixed. Ignored artists are left out.
- Updates happen only when you press "Update", on the result page or in "Your affinity playlists" on the Affinity page. "Forget" stops Tunelore from updating a playlist; the playlist stays in Spotify.

### Wrapped

- "Wrapped" (in the menu, and a card on Home) shows your year in music as a full-screen story: minutes listened, top artist, top songs, when you listen, new artists, the decades of your music and a summary. Tap, swipe or use the arrow keys to move on.
- Any year with plays can be opened at any time; the current year shows "so far". Years follow your timezone setting, and rankings count plays.
- "Share" turns the current slide into a 1080×1920 image (Instagram Story size). On a phone it opens the share sheet; on a computer it downloads the image.
- "Save playlist" writes the year's top 50 songs, without ignored artists, to a private playlist "Tunelore Top 2026" with a fixed cover. Pressing it again updates the same playlist.
- Past years are computed once and kept until new plays are imported into that year; the current year is refreshed at most every 6 hours.

### Combined (new in Tunelore)

- **Listening-aware alerts:** release and concert alerts include artists you listen to a lot, not only artists you follow.
- **Priority by play count:** sort releases and concerts by how much you play the artist.
- **One account:** one Spotify login and one set of user settings for everything.

## Architecture

Tunelore started from the your_spotify layout and is now developed on its own; upstream changes are no longer merged.

| Container | Role |
| --- | --- |
| `server` | Node.js/Express API (TypeScript). Polls Spotify, imports history, syncs releases and concerts, sends notifications. |
| `client` | React web app (MUI), installable as a PWA for push notifications. |
| `mongo` | MongoDB for listening history, releases, events and settings. |

Images are built for `linux/amd64`.

Tunelore needs your own Spotify app (client ID and secret) from the [Spotify developer dashboard](https://developer.spotify.com/dashboard). Release tracking needs the `user-follow-read` scope, which Tunelore requests at login.

## Run Tunelore

Tunelore ships as two images on GHCR (`ghcr.io/xinput/tunelore-server` and `ghcr.io/xinput/tunelore-client`, `linux/amd64`) plus MongoDB. The images are private, so log in first with `docker login ghcr.io` using a token with `read:packages`.

```sh
export API_ENDPOINT=http://127.0.0.1:8080
export CLIENT_ENDPOINT=http://127.0.0.1:3000
export SPOTIFY_PUBLIC=<your Spotify client ID>
export SPOTIFY_SECRET=<your Spotify client secret>
docker compose -f docker-compose.tunelore.yml up -d
```

Spotify rejects `localhost` redirect URIs, so use `127.0.0.1` and register `http://127.0.0.1:8080/oauth/spotify/callback` as the redirect URI in your Spotify app.

Data is stored in `./tunelore_db`. The database is called `tunelore`.

### Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `API_ENDPOINT`, `CLIENT_ENDPOINT` | yes | Public URLs of the server and the client. |
| `SPOTIFY_PUBLIC`, `SPOTIFY_SECRET` | yes | Your Spotify app's client ID and secret. Register `<API_ENDPOINT>/oauth/spotify/callback` as a redirect URI in the Spotify dashboard. |
| `MONGO_ENDPOINT` | yes | `mongodb://mongo:27017/tunelore` (set in the compose file). |
| `TICKETMASTER_API_KEY`, `JAMBASE_API_KEY` | no | Fallback concert providers only. Eventim needs no key. |
| `SETLISTFM_API_KEY` (or `SETLISTFM_API_KEY_FILE`) | no | [setlist.fm API key](https://www.setlist.fm/settings/api) (non-commercial use). Past concerts, setlists and the setlist.fm import. Without it, concert tracking uses Eventim only. |
| `DEGOOG_URL` | no | Base URL of a degoog instance, for example `https://search.example.com`. Enables the poster search. Without it, posters come from Eventim, Deezer or your uploads. |
| `EVENTS_DEFAULT_RADIUS_KM` | no | Default concert radius for new users. Default `65`. |
| `IMPORT_SPOTIFY_REQUESTS_PER_DAY` | no | Spotify requests per day that history imports may use to look up unknown tracks, on top of the normal traffic (only the import's own requests count, spread as 1/24 per hour). Plays of unknown tracks wait until then. Default `2000`. |
| `LASTFM_API_KEY` | no | [Last.fm API key](https://www.last.fm/api/account/create). Adds Last.fm similar artists to the weekly playlist recommendations. Without it, Deezer (no key needed) is the only recommendation source. |
| `TZ` | no | Server timezone, for example `Europe/Berlin`. Release and concert checks run at fixed hours from 06:00 and the weekly playlist is rebuilt at the day and hour set in Settings → Radar, both in this timezone. Default `UTC`. |
| `TIMEZONE` | no | Timezone for statistics when a user has not set one. Default `Europe/Paris`. |
| `CORS` | no | Allowed origins, comma separated. Default: the origin of `CLIENT_ENDPOINT`. |
| `COOKIE_VALIDITY_MS` | no | Login lifetime as a timespan such as `30d` or `12h`. Default `30d`. A bare number is read as milliseconds: `3600` is 3.6 seconds. The login is renewed while you use the app, so it only expires after that long without use. |
| `TRUST_PROXY` | no | Express [`trust proxy`](https://expressjs.com/en/guide/behind-proxies.html) setting. Default `loopback, linklocal, uniquelocal` (proxies on private networks). Needed so the login cookie gets the `Secure` flag behind an HTTPS reverse proxy. |
| `MAX_IMPORT_CACHE_SIZE` | no | Cache size for history imports. Default `100000`. |
| `IMPORT_DIR` | no | Folder for uploaded import files until their import is done. The production image uses `/app/data/imports`; mount a volume there so a container recreate does not lose a running import. Default `/tmp/imports/` outside Docker. |
| `MONGO_NO_ADMIN_RIGHTS` | no | Set to `true` when the MongoDB user has no admin rights. |
| `PROMETHEUS_USERNAME`, `PROMETHEUS_PASSWORD` | no | Enable the Prometheus metrics endpoint with basic auth. |
| `LOG_LEVEL` | no | `debug`, `info`, `warn` or `error`. Default `info`. |
| `PORT` | no | Server port. Default `8080`. |

Web Push (VAPID) keys are generated and stored in the database on first use, and ntfy is configured per user in the app, so neither needs an environment variable. Release and concert check intervals are set per user in Settings → Radar; the old `RELEASE_CRON` variable is ignored. The weekly playlist ("Tunelore Weekly", private) is also turned on per user in Settings → Radar.

### Cut-over from Spotinews

1. Start Tunelore and log in with Spotify. Tunelore asks for a new scope, so you approve once more.
2. Wait for the silent baseline sync. It records what already exists without sending alerts.
3. Enable push on each device and configure ntfy in the settings.
4. Stop Spotinews.

On iOS, Web Push only works after you add Tunelore to the home screen (Share, then Add to Home Screen) and open it from there.

## Releases

Every green push to `main` is released automatically. The release workflow bumps the version and pushes a version-bump commit to `main` as the bot, so run `git pull` before your next push.

## Credits and license

Tunelore is a fork of [your_spotify](https://github.com/Yooooomi/your_spotify) by Yooooomi and includes features from Spotinews. Like your_spotify, it is licensed under the [GNU GPL v3.0](LICENSE).

Tunelore is not affiliated with or endorsed by Spotify.

# Tunelore

**Tunelore** is a self-hosted companion for your Spotify account. It keeps a full record of what you listen to, tells you when artists you care about release new music, and alerts you when they play near you.

## Why

Two gaps led to Tunelore:

- **Spotify forgets your history.** The API only exposes the last 50 played tracks. Long-term statistics need a service that records every play.
- **Spotify dropped the "new releases from artists you follow" feed.** Release radar playlists are hit and miss. Concert announcements are easy to miss.

[your_spotify](https://github.com/Yooooomi/your_spotify) solves the first gap. Spotinews, a small personal app, solves the second. Tunelore merges both behind one login. Each side also makes the other better: listening history shows which artists matter to you, and that drives which releases and concerts you hear about.

## Features

### Listening statistics (from your_spotify)

- Records every play by polling Spotify's recently played endpoint.
- Imports past history from a Spotify privacy data export, including the full extended history.
- Dashboard with listening time, top songs, artists and albums, and listening by hour and day.
- Detail pages for each artist, album and track.
- Longest listening sessions.
- Multi-user, with an "affinity" view that compares the taste of several users.
- Read-only sharing of your stats through a public link.
- Settings for timezone, date format, dark mode, play count versus duration, and an artist blacklist.

### New releases (from Spotinews)

- Watches your followed artists and detects new albums, singles and EPs.
- Shows a feed of new releases with a direct Spotify link.
- Notifies you once per release through Web Push and/or [ntfy](https://ntfy.sh).

### Concerts (from Spotinews)

- Finds upcoming shows for your artists near a location and radius you choose.
- Uses Eventim as the primary source, with Ticketmaster and JamBase as optional fallbacks.
- Removes duplicate events and groups shows that share a venue and date, for example festivals.
- Notifies you about new shows. Calendar export (`.ics`) for each event.

### Combined (new in Tunelore)

- **Listening-aware alerts:** release and concert alerts can include artists you listen to a lot, not only artists you follow.
- **Priority by play count:** artists you play most rank first in the feeds and concert list.
- **One account:** one Spotify login and one set of user settings for everything.

## Architecture

Tunelore keeps the your_spotify layout, so upstream fixes stay easy to merge:

| Container | Role |
| --- | --- |
| `server` | Node.js/Express API (TypeScript). Polls Spotify, imports history, syncs releases and concerts, sends notifications. |
| `client` | React web app (MUI), installable as a PWA for push notifications. |
| `mongo` | MongoDB for listening history, releases, events and settings. |

Images are built for `linux/amd64`.

Tunelore needs your own Spotify app (client ID and secret) from the [Spotify developer dashboard](https://developer.spotify.com/dashboard). Release tracking needs the `user-follow-read` scope in addition to the scopes your_spotify uses.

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
| `SPOTIFY_PUBLIC`, `SPOTIFY_SECRET` | yes | Your existing Spotify app works. Add the new callback URL (`<API_ENDPOINT>/oauth/spotify/callback`) in the Spotify dashboard. |
| `MONGO_ENDPOINT` | yes | `mongodb://mongo:27017/tunelore` (set in the compose file and the server image). |
| `RELEASE_CRON` | no | Schedule for the release and concert sync. Default `0 8 * * *`. |
| `TICKETMASTER_API_KEY`, `JAMBASE_API_KEY` | no | Fallback concert providers only. Eventim needs no key. |
| `EVENTS_DEFAULT_RADIUS_KM` | no | Default concert radius for new users. Default `65`. |

Web Push (VAPID) keys are generated and stored in the database on first use, and ntfy is configured per user in the app, so neither needs an environment variable. All upstream your_spotify variables keep working.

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

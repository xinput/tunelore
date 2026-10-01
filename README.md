# Tunelore

**Tunelore** is a self-hosted companion for your Spotify account. It keeps a full record of what you listen to, tells you when artists you care about release new music, and alerts you when they play near you.

> **Status:** planning. Tunelore does not run yet. This README describes the target feature set.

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

Images target `amd64` and `arm64`, for example a Raspberry Pi.

Tunelore needs your own Spotify app (client ID and secret) from the [Spotify developer dashboard](https://developer.spotify.com/dashboard). Release tracking needs the `user-follow-read` scope in addition to the scopes your_spotify uses.

## Credits and license

Tunelore is a fork of [your_spotify](https://github.com/Yooooomi/your_spotify) by Yooooomi and includes features from Spotinews. Like your_spotify, it is licensed under the [GNU GPL v3.0](LICENSE).

Tunelore is not affiliated with or endorsed by Spotify.

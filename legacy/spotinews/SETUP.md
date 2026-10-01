# Deploying SpotiNews to Raspberry Pi

## 1. Create Spotify App

1. Go to https://developer.spotify.com/dashboard
2. Create a new app
3. Note the **Client ID** and **Client Secret**
4. Add redirect URI: `http://<your-pi-ip>:3000/auth/callback`

## 2. Configure Environment

Copy `.env.example` to `.env` and fill in:

```env
SPOTIFY_CLIENT_ID=your_id
SPOTIFY_CLIENT_SECRET=your_secret
NTFY_URL=http://192.168.1.x:8080
NTFY_TOPIC=spotinews
REDIRECT_URI=http://192.168.1.x:3000/auth/callback
```

## 3. Add PWA Icons

Place your icons at:
- `client/public/icons/icon-192.png` (192×192 PNG)
- `client/public/icons/icon-512.png` (512×512 PNG)

## 4. Deploy

```bash
docker-compose up -d
```

## 5. First-Time Setup

1. Open `http://<your-pi-ip>:3000` in browser
2. Click **Connect Spotify** and authorise
3. Open **Settings** → enter ntfy URL + topic → **Save**
4. Click **Subscribe this device** for push notifications
5. On iPhone: tap Share → **Add to Home Screen** for native push support

## 6. ntfy iOS App

Install the ntfy app from the App Store. Add your self-hosted server and subscribe to your topic (`spotinews` by default).

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { title: "Tunelore", body: "" };
  }

  event.waitUntil(
    self.registration.showNotification(data.title || "Tunelore", {
      body: data.body || "",
      icon: "/logo192.png",
      badge: "/brand/emblem.png",
      image: data.image,
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { uri: data.uri, url: data.url },
    }),
  );
});

// Apple WebKit rejects spotify: uris in openWindow and keeps open.spotify.com
// in Safari, so the app asks for a tap that iOS hands to the Spotify app.
const APPLE_WEBKIT =
  /iPhone|iPad|iPod|Macintosh/.test(self.navigator.userAgent) &&
  !/Chrome|Chromium|Firefox|Edg/.test(self.navigator.userAgent);

async function openInApp(path) {
  const list = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  for (const client of list) {
    if (!("focus" in client)) continue;
    if (path && "navigate" in client) {
      try {
        await client.navigate(path);
      } catch {
        continue;
      }
    }
    return client.focus();
  }
  return self.clients.openWindow(path || "/");
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { uri, url } = event.notification.data ?? {};
  const target = uri ?? url;

  event.waitUntil(
    (async () => {
      if (!target) return openInApp(null);
      if (uri && url && APPLE_WEBKIT) {
        const params = new URLSearchParams({
          spotify: url,
          title: event.notification.title,
        });
        return openInApp(`/releases?${params}`);
      }
      let win = null;
      try {
        win = await self.clients.openWindow(target);
      } catch {
        win = null;
      }
      if (!win && uri && url) {
        try {
          await self.clients.openWindow(url);
        } catch {
          // nothing left to try
        }
      }
    })(),
  );
});

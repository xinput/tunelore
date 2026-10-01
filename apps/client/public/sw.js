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
      badge: "/logo192.png",
      image: data.image,
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { uri: data.uri, url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { uri, url } = event.notification.data ?? {};
  const target = uri ?? url;

  event.waitUntil(
    (async () => {
      if (!target) {
        const list = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        for (const client of list) {
          if ("focus" in client) return client.focus();
        }
        return self.clients.openWindow("/");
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

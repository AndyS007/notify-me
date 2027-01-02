self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data?.json();
  } catch {
    // Older server versions sent only a sync signal.
  }
  event.waitUntil(
    self.registration.showNotification(message?.title || "Notify Me", {
      body: message?.body || "New notifications are available.",
      tag: message?.notificationId || "notify-me-sync",
      renotify: false,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const home = tabs.find((tab) => new URL(tab.url).pathname === "/");
      return home ? home.focus() : self.clients.openWindow("/");
    })(),
  );
});

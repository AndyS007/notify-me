// Keep captured messages and verification codes off the lock screen.
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("Notify Me", {
      body: "New notifications are available.",
      tag: "notify-me-sync",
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

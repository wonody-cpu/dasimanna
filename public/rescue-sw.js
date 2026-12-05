/* global self, clients */
self.addEventListener("push", (event) => {
  event.waitUntil(self.registration.showNotification("다시만나", {
    body: "새 수색 단서 또는 동네 소식이 있습니다.",
    tag: "dasimanna-new-clue",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((item) => new URL(item.url).origin === self.location.origin);
    if (existing) await existing.focus();
    else await clients.openWindow("/");
  })());
});

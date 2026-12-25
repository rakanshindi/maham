self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || "المهام", { body: d.body || "", icon: "icon-192.png", tag: d.tag, renotify: !!d.tag, dir: "rtl", lang: "ar", data: d.task || "" }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const id = e.notification.data, url = new URL(id ? "./?t=" + encodeURIComponent(id) : "./", self.registration.scope).href;
  e.waitUntil(self.clients.openWindow(url));
});

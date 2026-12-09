/* DronaIQ service worker: shows a push message and opens a page on this site. Nothing else. */
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = {}; }
  const title = typeof d.title === "string" && d.title ? d.title.slice(0, 80) : "School update";
  const body = typeof d.body === "string" ? d.body.slice(0, 160) : "";
  const url = typeof d.url === "string" && /^\/(?!\/)/.test(d.url) ? d.url : "/";
  event.waitUntil(self.registration.showNotification(title, { body, tag: typeof d.tag === "string" ? d.tag : undefined, data: { url } }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if (new URL(c.url).pathname === url.split("?")[0] && "focus" in c) return c.focus(); }
    return self.clients.openWindow(url);
  }));
});

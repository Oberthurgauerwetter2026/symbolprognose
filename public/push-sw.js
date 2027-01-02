/* Service Worker nur für Wetterwarn-Push (kein App-Caching). */
/* Versionskennung: bei Änderung erneuert sich der Worker sofort. */
const SW_VERSION = "2027-01-02-1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      console.info("[push-sw] aktiv", SW_VERSION);
    })(),
  ),
);

const FALLBACK_URL = "https://oberthurgauerwetter.ch/karten/warnungen";

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Wetterwarnung", body: event.data ? event.data.text() : "" };
  }
  const title = payload.title || "Wetterwarnung Oberthurgau";
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, {
        body: payload.body || "",
        tag: payload.tag || "wetterwarnung",
        data: { url: payload.url || FALLBACK_URL, warning: payload.badge === true },
        icon: payload.icon || "/icon-192.png",
        badge: "/icon-192.png",
      });
      if (payload.badge === true) await showWarningCount();
    })(),
  );
});

/* Zahl am App-Symbol: so viele Wetterwarnungen liegen ungelesen in den Mitteilungen. */
/* Nur Warnungen zählen; Redaktionsmeldungen führen ihre eigene Zahl. Geräte ohne diese Funktion bleiben unverändert. */
async function showWarningCount() {
  if (!self.navigator || typeof self.navigator.setAppBadge !== "function") return;
  try {
    const open = await self.registration.getNotifications();
    const count = open.filter((n) => n.data && n.data.warning === true).length;
    await self.navigator.setAppBadge(Math.max(1, count));
  } catch {
    /* Zähler ist Beiwerk: die Mitteilung selbst ist bereits angezeigt. */
  }
}

async function clearWarningCount() {
  if (!self.navigator || typeof self.navigator.clearAppBadge !== "function") return;
  try {
    await self.navigator.clearAppBadge();
  } catch {
    /* ohne Zähler weiter */
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || FALLBACK_URL;
  const wasWarning = !!(event.notification.data && event.notification.data.warning === true);
  event.waitUntil(
    (async () => {
      if (wasWarning) await clearWarningCount();
      let target = new URL(url, self.location.origin);
      if (target.hostname === "www." + self.location.hostname) {
        target = new URL(target.pathname + target.search + target.hash, self.location.origin);
      }
      const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of list) {
        const current = new URL(client.url);
        if (wasWarning && current.origin === target.origin && current.pathname === target.pathname) {
          if (client.url !== target.href && "navigate" in client) await client.navigate(target.href);
          if ("focus" in client) return client.focus();
        }
        if (!wasWarning && client.url.includes(url) && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(target.href);
    })(),
  );
});

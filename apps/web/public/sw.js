/* global indexedDB, crypto, Response, self, caches, URL, fetch */

const CACHE_NAME = "xianyu-shell-v1";
const STATIC_SHELL = ["/", "/manifest.webmanifest", "/icons/pwa-192.png", "/icons/pwa-512.png"];
const SHARE_DATABASE = "xianyu-share-target";
const SHARE_STORE = "drafts";

function openShareDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SHARE_DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SHARE_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeShareDraft(draft) {
  const database = await openShareDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(SHARE_STORE, "readwrite");
    transaction.objectStore(SHARE_STORE).put(draft);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
}

async function takeShareDraft(id) {
  const database = await openShareDatabase();
  const draft = await new Promise((resolve, reject) => {
    const transaction = database.transaction(SHARE_STORE, "readwrite");
    const store = transaction.objectStore(SHARE_STORE);
    const request = store.get(id);
    request.onsuccess = () => {
      store.delete(id);
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  database.close();
  return draft;
}

async function handleShareTarget(request) {
  const form = await request.formData();
  const title = String(form.get("title") || "").trim();
  const text = String(form.get("text") || "").trim();
  const url = String(form.get("url") || "").trim();
  const contentText = [title, text, url].filter(Boolean).join("\n");
  const id = crypto.randomUUID();
  await writeShareDraft({ id, contentText, sourceApp: "", receivedAt: new Date().toISOString() });
  return Response.redirect(`/?share_target=${encodeURIComponent(id)}#mobile-inbox`, 303);
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method === "POST" &&
    url.origin === self.location.origin &&
    url.pathname === "/share-target"
  ) {
    event.respondWith(handleShareTarget(event.request));
    return;
  }

  const isProtected =
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/api/") || url.pathname.startsWith("/health/"));
  if (event.request.method !== "GET" || isProtected) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => caches.match("/")));
    return;
  }

  if (["script", "style", "image", "font", "manifest"].includes(event.request.destination)) {
    event.respondWith(
      caches.match(event.request).then(
        (cached) =>
          cached ||
          fetch(event.request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
            }
            return response;
          }),
      ),
    );
  }
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "READ_SHARE_DRAFT" || typeof event.data.id !== "string") return;
  event.waitUntil(
    takeShareDraft(event.data.id).then((draft) => {
      event.source?.postMessage({ type: "SHARE_DRAFT", id: event.data.id, draft });
    }),
  );
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "经营工作台",
    body: "有一条新提醒",
    url: "/?view=inbox#mobile-inbox",
  };
  try {
    payload = { ...payload, ...event.data?.json() };
  } catch {
    // Invalid remote payloads fall back to the local, non-sensitive notification.
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/pwa-192.png",
      badge: "/icons/pwa-192.png",
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target = new URL("/?view=inbox#mobile-inbox", self.location.origin);
  try {
    const candidate = new URL(event.notification.data?.url || "/", self.location.origin);
    if (candidate.origin === self.location.origin) target = candidate;
  } catch {
    // Keep the safe same-origin fallback.
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const existing = clients[0];
      if (existing) {
        await existing.navigate(target.href);
        return existing.focus();
      }
      return self.clients.openWindow(target.href);
    }),
  );
});

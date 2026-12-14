/* lookout's service worker. It exists only because browsers ask a site to have one before they
   offer to install it. The fetch listener is deliberately empty: every request goes to the network
   exactly as it did without this worker, so lookout never caches, rewrites or answers a router
   response. There is no offline mode, and a network failure is still a failure. */
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

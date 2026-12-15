/* lookout install module: the Settings › Install app card, and the browser's install prompt.
   A plain script, loaded before app.js so the prompt event is caught even when it fires early;
   no build step. window.LK_INSTALL:
     draw()                         render the card from the browser's current state
     guide(env) -> { kind, status, text, action }
                                    what to say and whether to offer Install (pure, so dev/test-ui.mjs
                                    checks every state without a browser)
     install()                      open the browser's install prompt (when one was offered)
     state()                        guide() for the current browser
   Nothing is cached: the service worker is network-only, and the page keeps its own no-store
   requests. Apps need a secure address (HTTPS, or localhost): over plain HTTP on the LAN the
   prompt never comes, so the card explains the browser menu instead. The manifest's relative
   start_url and scope keep the dashboard's port and directory. Like the other relative assets,
   the worker needs a trailing slash on a reverse proxy's directory URL. */
(() => {
const G = typeof window !== "undefined" ? window : globalThis;
const doc = typeof document !== "undefined" ? document : null;
const K = G.LOOKOUT_KIT || {};
const esc = K.esc || (s => String(s ?? ""));
const toast = K.toast || (() => {});
let deferred = null, installed = false, outcome = null;

const ua = () => (G.navigator && G.navigator.userAgent) || "";
const isIOS = () => /iPad|iPhone|iPod/.test(ua()) || !!(G.navigator && G.navigator.platform === "MacIntel" && (G.navigator.maxTouchPoints || 0) > 1);
const isAndroid = () => /Android/i.test(ua());
function secure() {
  if (typeof G.isSecureContext === "boolean") return G.isSecureContext;
  const h = (G.location && G.location.hostname) || "";
  return (G.location && G.location.protocol) === "https:" || h === "localhost" || h === "127.0.0.1" || h === "[::1]";
}
// opened as an app, not in a browser tab (the display modes Chrome and Safari report)
const modes = ["standalone", "minimal-ui", "window-controls-overlay"];
function standalone() {
  try {
    if (G.matchMedia) for (const m of modes) if (G.matchMedia(`(display-mode: ${m})`).matches) return true;
  } catch (e) {}
  return !!(G.navigator && G.navigator.standalone);
}

/* what the card says. env can override any detection, which is how dev/test-ui.mjs checks the
   states on a machine that has none of them. */
function guide(env) {
  const e = {
    installed: installed || standalone(), prompt: !!deferred, secure: secure(), ios: isIOS(), android: isAndroid(),
    dismissed: outcome === "dismissed", accepted: outcome === "accepted", failed: outcome === "failed", ...(env || {})
  };
  if (e.installed) return {
    kind: "installed", status: "Installed", action: null,
    text: "Open lookout from your home screen, app list or dock. It still needs the router and won’t work offline."
  };
  if (e.prompt) return {
    kind: "ready", status: "Ready", action: "Install",
    text: "Open lookout in its own window. You’ll still need a connection to the router."
  };
  if (!e.secure) return {
    kind: "insecure", status: "Needs HTTPS", action: null,
    text: "For installation, open the HTTPS address from Settings → Remote access if you have one. " +
      (e.ios ? "For a shortcut, choose Share → Add to Home Screen." :
       e.android ? "For a shortcut, choose Add to Home screen in your browser menu." :
       "Otherwise, use your browser menu to create a shortcut or bookmark this page.")
  };
  if (e.accepted) return {
    kind: "accepted", status: "Install requested", action: null,
    text: "Check your home screen or app list for lookout. Your browser may still be installing it."
  };
  if (e.failed) return {
    kind: "failed", status: "From the browser menu", action: null,
    text: "Could not open the install prompt. Open the browser menu and look for Install app or Add to Home screen."
  };
  if (e.dismissed) return {
    kind: "dismissed", status: "From the browser menu", action: null,
    text: "The install prompt was closed. Open the browser menu, then choose Install app or Add to Home screen."
  };
  if (e.ios) return {
    kind: "ios", status: "Add to Home Screen", action: null,
    text: "Open the Share menu, then choose Add to Home Screen. It opens in its own window and still needs the router."
  };
  if (e.android) return {
    kind: "android", status: "Add to Home Screen", action: null,
    text: "Open the browser menu, then choose Install app or Add to Home screen. It opens in its own window and still needs the router."
  };
  return {
    kind: "menu", status: "From the browser menu", action: null,
    text: "Open the browser menu and look for Install app or Create shortcut. If there is no such entry, this browser cannot install it; use a bookmark instead. It still needs the router."
  };
}

function put(el, html) { if (el && el.__html !== html) { el.innerHTML = html; el.__html = html; } }
function draw() {
  if (!doc) return;
  const state = doc.getElementById("appState"), wrap = doc.getElementById("appBtnWrap"), text = doc.getElementById("appText");
  if (!state || !wrap || !text) return;
  const g = guide();
  if (state.textContent !== g.status) state.textContent = g.status;
  state.className = g.kind === "installed" ? "" : "dimv";
  if (text.textContent !== g.text) text.textContent = g.text;
  if (!g.action && wrap.contains(doc.activeElement)) state.focus();
  put(wrap, g.action ? `<button class="btn2 ghost" id="appBtn" type="button" aria-describedby="appText">${esc(g.action)}</button>` : "");
}

async function install() {
  if (!deferred) return;
  const p = deferred; deferred = null;
  try {
    await p.prompt();
  } catch (e) {
    outcome = "failed";
    toast("Could not open the install prompt. Use the browser menu instead.", "bad");
    draw();
    return;
  }
  // Only appinstalled confirms completion. An unreadable choice leaves the outcome unknown.
  try { outcome = (await p.userChoice)?.outcome; }
  catch (e) { outcome = null; }
  draw();
}

// the service worker only satisfies the browser's install check and never caches a response; over
// plain HTTP it cannot register at all, and the card says why.
function register() {
  const sw = G.navigator && G.navigator.serviceWorker;
  if (!secure() || !sw || typeof sw.register !== "function") return;
  try { sw.register("service-worker.js", { updateViaCache: "none" }).catch(() => {}); } catch (e) {}
}

if (doc) {
  doc.addEventListener("click", e => {
    if (e.target.closest && e.target.closest("#appBtn")) { e.preventDefault(); install(); }
  });
}
if (typeof G.addEventListener === "function") {
  G.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferred = e; outcome = null;
    draw();
  });
  G.addEventListener("appinstalled", () => {
    installed = true; deferred = null;
    draw();
    toast("Installed. Open lookout from your home screen or app list.");
  });
}
if (G.matchMedia) for (const m of modes) {
  const mode = G.matchMedia(`(display-mode: ${m})`);
  if (typeof mode.addEventListener === "function") mode.addEventListener("change", draw);
  else if (typeof mode.addListener === "function") mode.addListener(draw);
}

G.LK_INSTALL = { draw, guide, install, state: () => guide() };
register();
if (doc && doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", draw); else draw();
})();

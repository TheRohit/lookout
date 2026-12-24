#!/usr/bin/env python3
"""Capture Android screenshots from the mock dashboard.

Boots a headless emulator AVD, installs the debug APK, signs in against
dev/mock.py (10.0.2.2:8765, key devkey), walks the app with uiautomator
text/description taps, verifies an expected marker is on screen (and that
no system "isn't responding" dialog is up) before every screencap. The
mock runs with --sites --aps=2 by default so saved device activity and
the Access points list are populated; extra switches append via --mock-arg.

Usage:
  python3 android/tools/capture_screenshots.py --only phone
  python3 android/tools/capture_screenshots.py --only tablet
  python3 android/tools/capture_screenshots.py            # both
Options: --avd-phone/--avd-tablet, --out DIR, --mock-arg (repeatable),
--keep-emulator, --apk PATH.
"""
import argparse, os, re, shutil, socket, subprocess, sys, time
import xml.etree.ElementTree as ET

PKG = "dev.rohitm.lookout"
APK_DEFAULT = "android/app/build/outputs/apk/debug/app-debug.apk"

def find_binary(name, candidates):
    w = shutil.which(name)
    if w: return w
    for c in candidates:
        if os.path.exists(c): return c
    raise SystemExit(f"cannot find {name}; tried {candidates}")

class Device:
    def __init__(self, adb):
        self.adb = adb; self.serial = None
    def run(self, *args, timeout=120):
        r = subprocess.run([self.adb, "-s", self.serial, *args],
                           capture_output=True, text=True, timeout=timeout)
        return r
    def shell(self, cmd, timeout=120):
        return self.run("shell", cmd, timeout=timeout)
    def tap(self, x, y):
        self.shell(f"input tap {int(x)} {int(y)}")
    # ---- uiautomator dump ----
    def dump(self):
        self.shell("uiautomator dump /sdcard/cap.xml", timeout=60)
        r = self.run("exec-out", "cat", "/sdcard/cap.xml", timeout=60)
        if not r.stdout.strip().startswith("<?xml"):
            raise RuntimeError(f"bad dump: {r.stdout[:200]!r}")
        root = ET.fromstring(r.stdout)
        nodes = []
        for n in root.iter("node"):
            m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", n.get("bounds", ""))
            if not m: continue
            x1, y1, x2, y2 = map(int, m.groups())
            nodes.append(dict(text=n.get("text", ""), desc=n.get("content-desc", ""),
                              cls=n.get("class", ""), x1=x1, y1=y1, x2=x2, y2=y2,
                              cx=(x1+x2)//2, cy=(y1+y2)//2))
        return nodes
    def texts(self, nodes):
        return [n["text"] for n in nodes if n["text"]] + [n["desc"] for n in nodes if n["desc"]]
    def dismiss_dialogs(self, nodes):
        joined = " | ".join(self.texts(nodes))
        if "isn't responding" in joined or "not responding" in joined:
            for n in nodes:
                if n["text"] == "Wait":
                    print("  dismissing system dialog (Wait)"); self.tap(n["cx"], n["cy"]); time.sleep(2); return True
        if "Force stop" in joined and "Wait" in self.texts(nodes):
            for n in nodes:
                if n["text"] == "Wait":
                    print("  dismissing ANR dialog (Wait)"); self.tap(n["cx"], n["cy"]); time.sleep(2); return True
        return False
    def find(self, nodes, text=None, desc=None, contains=False):
        hits = []
        for n in nodes:
            if text is not None:
                ok = (text in n["text"]) if contains else (n["text"] == text)
            elif desc is not None:
                ok = (desc in n["desc"]) if contains else (n["desc"] == desc)
            else: ok = False
            if ok: hits.append(n)
        return hits
    def wait_for(self, marker, timeout=40, shuffle=None):
        deadline = time.time() + timeout
        last = ""
        while time.time() < deadline:
            try: nodes = self.dump()
            except Exception as e:
                last = str(e); time.sleep(1.5); continue
            if self.dismiss_dialogs(nodes):
                continue
            joined = " | ".join(self.texts(nodes))
            last = joined[:300]
            if marker in joined:
                return nodes
            time.sleep(1.2)
        raise RuntimeError(f"timeout waiting for {marker!r}; screen shows: {last}")
    def tap_text(self, text, prefer=None, timeout=25, contains=False):
        # Poll for the exact node itself, not wait_for(text): a substring
        # marker can match a heading ("Connect to your router") on the
        # first dump, before the button node has settled into the tree.
        deadline = time.time() + timeout
        last_nodes, last = [], ""
        while time.time() < deadline:
            try: nodes = self.dump()
            except Exception: time.sleep(1.2); continue
            if self.dismiss_dialogs(nodes): continue
            last_nodes = nodes; last = " | ".join(self.texts(nodes))[:400]
            hits = self.find(nodes, text=text, contains=contains)
            if not hits: hits = self.find(nodes, desc=text, contains=contains)
            if hits:
                if prefer == "leftmost": hits.sort(key=lambda n: n["cx"])
                elif prefer == "bottommost": hits.sort(key=lambda n: -n["cy"])
                elif prefer == "topmost": hits.sort(key=lambda n: n["cy"])
                n = hits[0]
                print(f"  tap {text!r} at {n['cx']},{n['cy']}")
                self.tap(n["cx"], n["cy"]); time.sleep(2.5)
                return nodes
            time.sleep(1.2)
        hits = [n for n in last_nodes if text in n["text"] or text in n["desc"]]
        hits.sort(key=lambda n: len(n["text"] or n["desc"]))
        if hits:
            n = hits[0]
            print(f"  tap {text!r} at {n['cx']},{n['cy']} (contains fallback)")
            self.tap(n["cx"], n["cy"]); time.sleep(2.5)
            return last_nodes
        raise RuntimeError(f"no tappable node for {text!r}; screen shows: {last}")
    def tap_desc(self, desc, timeout=25):
        deadline = time.time() + timeout
        while time.time() < deadline:
            try: nodes = self.dump()
            except Exception: time.sleep(1.2); continue
            if self.dismiss_dialogs(nodes): continue
            hits = self.find(nodes, desc=desc)
            if hits:
                n = hits[0]; print(f"  tap desc {desc!r} at {n['cx']},{n['cy']}")
                self.tap(n["cx"], n["cy"]); time.sleep(2.5); return nodes
            time.sleep(1.2)
        raise RuntimeError(f"no tappable node with description {desc!r}")
    def scroll_down(self):
        # swipe up in the middle of the content area
        self.shell("input swipe 540 1900 540 600 250"); time.sleep(1.5)
    def find_visible(self, nodes, text):
        """Exact-text nodes fully on screen and clear of the bottom bar.
        Uiautomator reports partially clipped nodes at the fold; tapping
        those is unreliable, so keep scrolling until the node is whole."""
        h = max((n["y2"] for n in nodes), default=2400)
        return [n for n in self.find(nodes, text=text) if n["y1"] > 100 and n["y2"] < h - 260]
    def scroll_until_tap(self, text, tries=10):
        for _ in range(tries):
            nodes = self.dump()
            if self.dismiss_dialogs(nodes): continue
            hits = self.find_visible(nodes, text)
            if hits:
                n = min(hits, key=lambda n: n["cy"])
                print(f"  tap {text!r} at {n['cx']},{n['cy']} (scrolled into view)")
                self.tap(n["cx"], n["cy"]); time.sleep(2.5)
                return nodes
            self.scroll_down()
        raise RuntimeError(f"could not scroll to {text!r}")
    def back(self):
        self.shell("input keyevent 4"); time.sleep(2)
    def capture(self, path, marker):
        nodes = self.wait_for(marker, timeout=30)
        joined = " | ".join(self.texts(nodes))
        assert "isn't responding" not in joined and "Force stop" not in joined, f"dialog visible on {path}"
        time.sleep(3)  # let charts/data settle and any transient taskbar hide
        nodes = self.dump()
        assert "isn't responding" not in " ".join(self.texts(nodes)), f"dialog appeared before {path}"
        r2 = subprocess.run([self.adb, "-s", self.serial, "exec-out", "screencap", "-p"],
                            capture_output=True, timeout=60)
        data = r2.stdout
        assert data[:8] == b"\x89PNG\r\n\x1a\n", f"screencap failed for {path}: {data[:80]!r}"
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        with open(path, "wb") as f: f.write(data)
        print(f"CAP {path} ({len(data)} bytes, marker {marker!r} verified)")

def wait_port(port, timeout=30):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=2): return
        except OSError: time.sleep(1)
    raise RuntimeError(f"port {port} never opened")

def boot_emulator(emulator, adb, avd):
    before = subprocess.run([adb, "devices"], capture_output=True, text=True).stdout
    before = {l.split()[0] for l in before.splitlines() if l.strip() and not l.startswith("List")}
    proc = subprocess.Popen([emulator, "-avd", avd, "-no-window", "-no-audio",
                             "-no-boot-anim", "-no-snapshot-load", "-no-snapshot-save"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.time() + 420
    serial = None
    while time.time() < deadline:
        out = subprocess.run([adb, "devices"], capture_output=True, text=True).stdout
        now = {l.split()[0] for l in out.splitlines() if l.strip() and not l.startswith("List")}
        new = [s for s in now - before if s.startswith("emulator-")]
        if new:
            serial = new[0]
            r = subprocess.run([adb, "-s", serial, "shell", "getprop", "sys.boot_completed"],
                               capture_output=True, text=True, timeout=30)
            if "1" in r.stdout:
                break
        time.sleep(3)
    else:
        proc.kill(); raise RuntimeError(f"emulator {avd} did not boot")
    print(f"emulator {avd} booted as {serial}")
    return proc, serial

def setup_device(dev, apk):
    dev.shell("cmd uimode night yes")
    dev.shell("settings put global window_animation_scale 0")
    dev.shell("settings put global transition_animation_scale 0")
    dev.shell("settings put global animator_duration_scale 0")
    r = subprocess.run([dev.adb, "-s", dev.serial, "install", "-r", apk],
                       capture_output=True, text=True, timeout=600)
    print("install:", (r.stdout + r.stderr).strip()[-200:])
    dev.shell(f"pm clear {PKG}")
    r = dev.shell(f"am start -W -n {PKG}/.MainActivity", timeout=120)
    print("launch:", r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr.strip()[-200:])
    def login_fields():
        nodes = dev.wait_for("Connect to your router", timeout=90)
        fields = [n for n in nodes if "EditText" in n["cls"]]
        if len(fields) < 2:  # fall back to the prefilled address / key placeholder nodes
            addr = dev.find(nodes, text="192.168.1.1:8080")
            key = dev.find(nodes, text="From lookout key on the router")
            fields = addr[:1] + key[:1]
        assert len(fields) >= 2, f"login fields not found: {fields}"
        return fields
    # Re-find fields before each tap: opening the keyboard shifts the
    # centred wide (tablet) login layout, so pre-keyboard coords go stale.
    fields = login_fields()
    print("  login: address field"); dev.tap(fields[0]["cx"], fields[0]["cy"]); time.sleep(1)
    dev.shell("input keycombination 113 29"); time.sleep(0.5)  # ctrl+a
    dev.run("shell", "input", "text", "10.0.2.2:8765"); time.sleep(0.5)
    dev.shell("input keyevent 4"); time.sleep(1)  # BACK: close the IME (ESC does not reliably)
    fields = login_fields()
    print("  login: key field"); dev.tap(fields[1]["cx"], fields[1]["cy"]); time.sleep(1)
    dev.run("shell", "input", "text", "devkey"); time.sleep(0.5)
    dev.shell("input keyevent 4"); time.sleep(1)
    dev.tap_text("Connect")
    dev.wait_for("Data used today", timeout=90)
    time.sleep(3)
    print("  logged in against mock")

def phone_flow(dev, out):
    dev.capture(f"{out}/android-phone-home.png", "Data used today")
    dev.tap_text("Devices", prefer="bottommost")
    dev.wait_for("Search name, IP, MAC or app")
    dev.capture(f"{out}/android-phone-devices.png", "Filters")
    dev.tap_text("DESKTOP 4K7M2QX")
    dev.wait_for("Connection")
    dev.capture(f"{out}/android-phone-device.png", "Connection")
    # saved activity: the Connections tab holds the Live / Saved history
    # segmented control; Saved history fetches op=day for this device.
    dev.scroll_until_tap("Connections")
    dev.scroll_until_tap("Saved history")
    # The Date/samples rows sit below the search field; depending on where
    # the chips landed they can be just below the fold. Nudge up gently
    # (small swipes) until the Date row is on screen.
    for _ in range(8):
        nodes = dev.dump()
        if dev.dismiss_dialogs(nodes):
            continue
        h = max((n["y2"] for n in nodes), default=2400)
        if any(n["y2"] < h - 500 for n in dev.find(nodes, text="Date")):
            break
        dev.shell("input swipe 540 1500 540 1150 250"); time.sleep(1.2)
    try:
        dev.wait_for("samples", timeout=20)
    except RuntimeError:
        print("  note: no saved samples text; capturing the saved-history state as shown")
    dev.capture(f"{out}/android-phone-activity.png", "Date")
    dev.back(); dev.wait_for("Search name, IP, MAC or app")
    dev.tap_text("DESKTOP 4K7M2QX"); dev.wait_for("Connection")
    dev.tap_desc("Edit name and type")
    dev.wait_for("Device type")
    dev.capture(f"{out}/android-phone-device-edit.png", "Name and type")
    dev.tap_text("Cancel"); time.sleep(1)
    dev.back(); dev.wait_for("Search name, IP, MAC or app")
    dev.tap_text("Insights", prefer="bottommost")
    dev.wait_for("Overview")
    dev.tap_text("3 months")
    dev.capture(f"{out}/android-phone-insights.png", "Last 3 months")
    dev.tap_text("More", prefer="bottommost")
    dev.wait_for("Every part of lookout")
    dev.tap_text("Performance")
    dev.capture(f"{out}/android-phone-performance.png", "Processor and memory")
    dev.back(); dev.wait_for("Every part of lookout")
    dev.tap_text("Map")
    dev.capture(f"{out}/android-phone-map.png", "of data stays")
    dev.back(); dev.wait_for("Every part of lookout")
    dev.tap_text("Wi-Fi")
    dev.capture(f"{out}/android-phone-wifi.png", "Packets resent")
    dev.back(); dev.wait_for("Every part of lookout")
    dev.tap_text("Settings")
    dev.capture(f"{out}/android-phone-settings.png", "Firmware")
    dev.tap_text("Recording & history")
    dev.capture(f"{out}/android-phone-settings-recording.png", "History storage")

def tablet_flow(dev, out):
    dev.capture(f"{out}/android-tablet-home.png", "Data used today")
    dev.tap_text("Devices", prefer="leftmost")
    dev.wait_for("Search name, IP, MAC or app")
    dev.capture(f"{out}/android-tablet-devices.png", "Filters")
    dev.tap_text("Insights", prefer="leftmost"); dev.wait_for("Overview")
    dev.tap_text("3 months")
    dev.capture(f"{out}/android-tablet-insights.png", "Last 3 months")
    dev.tap_text("Map", prefer="leftmost")
    dev.capture(f"{out}/android-tablet-map.png", "of data stays")
    dev.tap_text("Wi-Fi", prefer="leftmost")
    dev.capture(f"{out}/android-tablet-wifi.png", "Packets resent")
    dev.tap_text("Access points", prefer="leftmost")
    dev.capture(f"{out}/android-tablet-aps.png", "Upstairs")
    dev.tap_text("Performance", prefer="leftmost")
    dev.capture(f"{out}/android-tablet-performance.png", "Processor and memory")
    dev.tap_text("Settings", prefer="leftmost")
    dev.capture(f"{out}/android-tablet-settings.png", "Firmware")

def set_taskbar_hidden(dev, hidden):
    # Tablet builds pin a launcher taskbar (app icons) over the bottom of
    # every screen, including screenshots. It is owned by the HOME app:
    # disable that package for the capture, re-enable it afterwards.
    if hidden:
        r = dev.shell("cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME")
        m = re.search(r"^([a-zA-Z][\w.]*)/", r.stdout or "", re.M)
        pkg = m.group(1) if m else "com.google.android.apps.nexuslauncher"
        dev.home_pkg = pkg  # resolve again at restore time would find a fallback HOME app
    else:
        pkg = getattr(dev, "home_pkg", "com.google.android.apps.nexuslauncher")
    if hidden:
        dev.shell(f"pm disable-user --user 0 {pkg}")
        print(f"  taskbar hidden (disabled HOME package {pkg})")
    else:
        dev.shell(f"pm enable {pkg}")
        print(f"  taskbar restored (enabled HOME package {pkg})")
    time.sleep(2)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["phone", "tablet", "both"], default="both")
    ap.add_argument("--out", default="docs-site/public/screens")
    ap.add_argument("--apk", default=APK_DEFAULT)
    ap.add_argument("--avd-phone", default="lookout_phone")
    ap.add_argument("--avd-tablet", default="lookout_tablet")
    ap.add_argument("--mock-arg", action="append", default=[])
    ap.add_argument("--keep-emulator", action="store_true")
    args = ap.parse_args()

    adb = find_binary("adb", ["/opt/homebrew/share/android-commandlinetools/platform-tools/adb",
                              os.path.expanduser("~/Library/Android/sdk/platform-tools/adb")])
    emu_bin = find_binary("emulator", ["/opt/homebrew/share/android-commandlinetools/emulator/emulator",
                                       os.path.expanduser("~/Library/Android/sdk/emulator/emulator")])
    repo = os.getcwd()
    # --sites populates saved device activity; --aps=2 populates Access points.
    mock = subprocess.Popen(["python3", "dev/mock.py", "8765", "--sites", "--aps=2", *args.mock_arg],
                            cwd=repo, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        wait_port(8765)
        jobs = []
        if args.only in ("phone", "both"): jobs.append((args.avd_phone, phone_flow, False))
        if args.only in ("tablet", "both"): jobs.append((args.avd_tablet, tablet_flow, True))
        for avd, flow, tablet in jobs:
            proc, serial = boot_emulator(emu_bin, adb, avd)
            dev = Device(adb); dev.serial = serial
            try:
                if tablet:
                    # A crashed earlier run may have left the launcher disabled.
                    for pkg in ("com.google.android.apps.nexuslauncher",
                                "com.google.android.apps.pixellauncher", "com.android.launcher3"):
                        dev.shell(f"pm enable {pkg}")
                setup_device(dev, args.apk)
                if tablet: set_taskbar_hidden(dev, True)
                flow(dev, args.out)
            finally:
                if tablet: set_taskbar_hidden(dev, False)
                if not args.keep_emulator:
                    subprocess.run([adb, "-s", serial, "emu", "kill"], capture_output=True, timeout=30)
                    try: proc.wait(timeout=60)
                    except Exception: proc.kill()
    finally:
        mock.terminate()
    print("done")

if __name__ == "__main__":
    main()
# OpenWrt package for lookout (plan section 11.1). Scripts only (PKGARCH all): the same
# Makefile gives an .apk with the 25.12 SDK and an .ipk with the 24.10 SDK.
#
# Use it as a feed (the repository's packaging/openwrt directory):
#   echo "src-link lookout /path/to/lookout/packaging/openwrt" >> feeds.conf
#   ./scripts/feeds update lookout && ./scripts/feeds install lookout
#   make defconfig && make package/lookout/compile V=s
# or let dev/build-packages.sh do all of it in the openwrt/sdk Docker images.
# What goes where, with which mode, is packaging/manifest (the tarballs use the same file);
# packaging/stage.sh lays it out from the repository.

include $(TOPDIR)/rules.mk

PKG_NAME:=lookout
PKG_VERSION:=$(strip $(shell cat $(CURDIR)/../../VERSION 2>/dev/null || echo 0.0.0))
PKG_RELEASE:=1

PKG_MAINTAINER:=TheRohit <26402685+TheRohit@users.noreply.github.com>
PKG_LICENSE:=MIT
PKG_LICENSE_FILES:=LICENSE

include $(INCLUDE_DIR)/package.mk

LOOKOUT_PACKAGING := $(CURDIR)/../..

define Package/lookout
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=Web Servers/Proxies
  TITLE:=Network dashboard that runs on the router
  URL:=https://github.com/TheRohit/lookout
  PKGARCH:=all
  DEPENDS:=+lua +luci-lib-jsonc +luci-lib-nixio +iw +uhttpd
  USERID:=lookout=383:lookout=383
endef

define Package/lookout/description
  lookout shows every device on the network, what it is doing right now, Wi-Fi
  health, DNS activity and history, from a web page served by the router itself.
  After install it waits in setup mode and records nothing until setup is done:
  open the address it prints, or run `lookout setup`.
  Recommended: libubus-lua libuci-lua. Optional by feature: tcpdump-mini (packet
  capture), ca-bundle (downloads), nlbwmon (byte accounting with hardware offload).
  App and provider logos (www/icons.js) are shapes from Simple Icons (CC0) and the
  services' own site icons; the names and logos are trademarks of their owners and
  only label which service a device is talking to.
  Remote access (Tailscale, Cloudflare Tunnel) is set up from Settings; nothing
  for it is installed until you ask.
endef

# /etc/lookout/ (setup code, key) is kept across sysupgrade by files/lookout.keep. It is not
# listed here: the build appends directory conffiles to keep.d, which would list it twice.
define Package/lookout/conffiles
/etc/config/lookout
endef

define Build/Prepare
	rm -rf $(PKG_BUILD_DIR)
	mkdir -p $(PKG_BUILD_DIR)
endef

# the package's files as packaging/manifest lays them out; every page's scripts and stylesheets
# get a content version (plan 3.2), and lookout.init gets uhttpd's flags (packaging/values.conf)
define Build/Compile
	sh $(LOOKOUT_PACKAGING)/stage.sh package $(PKG_BUILD_DIR)/root
endef

define Package/lookout/install
	$(CP) $(PKG_BUILD_DIR)/root/. $(1)/
	echo "$(PKG_VERSION)-r$(PKG_RELEASE)" > $(1)/usr/lib/lookout/VERSION
endef

# Upgrade: the default post-upgrade only starts the service, and procd leaves a running instance
# alone, so the old collector would keep running next to the new web pages until a reboot (apk
# runs no prerm on upgrade). Restart it.
define Package/lookout/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
[ "$${PKG_UPGRADE:-0}" = 1 ] && /etc/init.d/lookout restart >/dev/null 2>&1
exit 0
endef

# Removal: the default prerm stops and disables the service (a clean stop that saves history).
# This also drops lookout's own firewall rules and its RAM directory. History (data_dir) and
# settings (/etc/lookout, /etc/config/lookout) stay, so a reinstall needs no setup. On an opkg
# upgrade (PKG_UPGRADE=1) it only stops the service: the new version starts it again.
define Package/lookout/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/lookout stop >/dev/null 2>&1
[ "$${PKG_UPGRADE:-0}" = 1 ] && exit 0
# apk may purge the files even on failure. Do not restart a collector
# that could reattach the route during removal. opkg can abort removal.
/usr/lib/lookout/cli.lua _uninstall || { [ -n "$${PKG_UPGRADE}" ] && /etc/init.d/lookout start; exit 1; }
exit 0
endef

# opkg leaves the package's (now empty) directories behind; remove those, never a file.
define Package/lookout/postrm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
for d in /usr/lib/lookout /usr/share/lookout; do
	[ -d "$$d" ] && find "$$d" -depth -type d -exec rmdir {} \; 2>/dev/null
done
exit 0
endef

$(eval $(call BuildPackage,lookout))

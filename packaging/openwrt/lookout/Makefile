# OpenWrt package for lookout (plan section 11.1). Scripts only (PKGARCH all): the same
# Makefile gives an .apk with the 25.12 SDK and an .ipk with the 24.10 SDK.
#
# Use it as a feed (the repository's packaging/openwrt directory):
#   echo "src-link lookout /path/to/lookout/packaging/openwrt" >> feeds.conf
#   ./scripts/feeds update lookout && ./scripts/feeds install lookout
#   make defconfig && make package/lookout/compile V=s
# or let dev/build-packages.sh do all of it in the openwrt/sdk Docker images.
# The sources are the repository's router/ directory (LOOKOUT_SRC to point elsewhere).

include $(TOPDIR)/rules.mk

PKG_NAME:=lookout
PKG_VERSION:=$(strip $(shell cat $(CURDIR)/../../VERSION 2>/dev/null || echo 0.0.0))
PKG_RELEASE:=1

PKG_MAINTAINER:=TheRohit <26402685+TheRohit@users.noreply.github.com>
PKG_LICENSE:=MIT
PKG_LICENSE_FILES:=LICENSE

include $(INCLUDE_DIR)/package.mk

LOOKOUT_SRC ?= $(CURDIR)/../../../router
LOOKOUT_FILES := $(CURDIR)/files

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
	$(CP) $(LOOKOUT_SRC)/. $(PKG_BUILD_DIR)/
	find $(PKG_BUILD_DIR) -name '._*' -delete
	$(CP) $(LOOKOUT_FILES) $(PKG_BUILD_DIR)/pkgfiles
	$(CP) $(CURDIR)/../../../LICENSE $(PKG_BUILD_DIR)/LICENSE 2>/dev/null || true
endef

# script and stylesheet addresses get a content version, so caches never serve an old file
# with a new page (plan 3.2; httpd.lua does the same at request time on tarball installs)
define Build/Compile
	sh $(PKG_BUILD_DIR)/pkgfiles/stamp-index.sh $(PKG_BUILD_DIR)/www
endef

define Package/lookout/install
	$(INSTALL_DIR) $(1)/usr/lib/lookout $(1)/usr/share/lookout/www/api
	$(CP) $(PKG_BUILD_DIR)/lib $(1)/usr/lib/lookout/
	rm -rf $(1)/usr/lib/lookout/lib/lookout/vendor/airtel/tarball
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/lookoutd.lua $(PKG_BUILD_DIR)/cli.lua $(PKG_BUILD_DIR)/remote-job.lua \
		$(PKG_BUILD_DIR)/adblock.sh $(PKG_BUILD_DIR)/turso-send.sh $(PKG_BUILD_DIR)/pkgfiles/tunnel-run $(1)/usr/lib/lookout/
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/api.lua $(PKG_BUILD_DIR)/sink-send.lua $(PKG_BUILD_DIR)/probe.lua $(PKG_BUILD_DIR)/geohints.txt $(1)/usr/lib/lookout/
	echo "$(PKG_VERSION)-r$(PKG_RELEASE)" > $(1)/usr/lib/lookout/VERSION
	$(CP) $(PKG_BUILD_DIR)/www/. $(1)/usr/share/lookout/www/
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/pkgfiles/api-cgi $(1)/usr/share/lookout/www/api/x
	# the setup wizard's calls: uhttpd runs this for /api/setup/<name> with PATH_INFO=/<name>
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/pkgfiles/api-cgi $(1)/usr/share/lookout/www/api/setup
	# /api/remote/<name> (guided remote access): the same entry; api.lua reads PATH_INFO
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/pkgfiles/api-cgi $(1)/usr/share/lookout/www/api/remote
	$(INSTALL_DIR) $(1)/usr/bin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/pkgfiles/lookout.cli $(1)/usr/bin/lookout
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/pkgfiles/lookout.init $(1)/etc/init.d/lookout
	# cloudflared for a tunnel set up in Settings → Remote access; does nothing until then
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/pkgfiles/lookout-tunnel.init $(1)/etc/init.d/lookout-tunnel
	$(INSTALL_DIR) $(1)/etc/config
	# 0644, not INSTALL_CONF's 0600: the unprivileged web server reads it (it holds no secrets;
	# those are mode-600 files under /etc/lookout). uci commit keeps the mode.
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/pkgfiles/lookout.config $(1)/etc/config/lookout
	$(INSTALL_DIR) $(1)/etc/uci-defaults
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/pkgfiles/lookout.defaults $(1)/etc/uci-defaults/90-lookout
	$(INSTALL_DIR) $(1)/lib/upgrade/keep.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/pkgfiles/lookout.keep $(1)/lib/upgrade/keep.d/lookout
endef

# Removal: the default prerm stops and disables the service (a clean stop that saves history).
# This also drops lookout's own firewall rules and its RAM directory. History (data_dir) and
# settings (/etc/lookout, /etc/config/lookout) stay, so a reinstall needs no setup.
define Package/lookout/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/lookout stop >/dev/null 2>&1
/usr/lib/lookout/cli.lua _uninstall 2>/dev/null || true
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

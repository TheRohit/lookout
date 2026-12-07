# Optional brand-logo pack for lookout (plan 11.1, owner's decision 18.1): without it the
# dashboard draws a coloured initial for each app and for the ISP, so the main package carries no
# third-party marks. Installing it only adds /usr/share/lookout/www/icons.js; the page picks it up
# on the next load (no restart).
include $(TOPDIR)/rules.mk

PKG_NAME:=lookout-icons
PKG_VERSION:=$(strip $(shell cat $(CURDIR)/../../VERSION 2>/dev/null || echo 0.0.0))
PKG_RELEASE:=1

PKG_MAINTAINER:=TheRohit <26402685+TheRohit@users.noreply.github.com>
PKG_LICENSE:=CC0-1.0

include $(INCLUDE_DIR)/package.mk

LOOKOUT_SRC ?= $(CURDIR)/../../../router

define Package/lookout-icons
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=Web Servers/Proxies
  TITLE:=Brand logos for the lookout dashboard (optional)
  URL:=https://github.com/TheRohit/lookout
  PKGARCH:=all
  DEPENDS:=+lookout
endef

define Package/lookout-icons/description
  Logos for the apps and internet providers lookout recognises, shown instead of
  coloured initials. Shapes from Simple Icons (CC0) and the services' own site
  icons. The names and logos are trademarks of their owners; they are used only
  to label which service a device is talking to.
endef

define Build/Prepare
	rm -rf $(PKG_BUILD_DIR)
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) $(LOOKOUT_SRC)/www/icons.js $(PKG_BUILD_DIR)/
endef

define Build/Compile
endef

define Package/lookout-icons/install
	$(INSTALL_DIR) $(1)/usr/share/lookout/www
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/icons.js $(1)/usr/share/lookout/www/icons.js
endef

$(eval $(call BuildPackage,lookout-icons))

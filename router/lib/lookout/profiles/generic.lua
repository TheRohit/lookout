-- Profile for any OpenWrt router: no pins, no vendor modules; interfaces, Wi-Fi and the rest
-- are auto-detected by config.lua (plan section 6.3). Phase 5 adds the generic probes
-- (system_ubus, net_ubus, wifi_hostapd, hosts_leases, fw_nft, ...) that this profile selects.
return {
  id = "generic",
  match = function() return true end,
  defaults = {},          -- nothing: config.lua's built-in defaults and auto-detection apply
  probes = {},            -- phase 3/5: unpinned domains auto-detect
  board = { model = "OpenWrt router", soc = "", fw = "OpenWrt" },
  quirks = { hostname_ignore = {}, klog_keep = { "anic", "Oops" }, klog_drop = {} },
  vendor = {},
}

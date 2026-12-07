-- Airtel vendor module: wording for the Realtek rtk_wifi6 driver. The kernel-line filter
-- itself (keep RTW lines, drop site-survey and MIB chatter) is data in the profile's quirks.
local M = { name = "kernel log" }

-- friendly name for the module a kernel crash happened in
function M.crash_where(mod)
  if mod == "rtk_wifi6" then return "the Wi-Fi driver (rtk_wifi6)" end
end

-- the station a driver line says disconnected ("RTW: OnDisassoc ... ta=<mac>"), or nil
function M.disconnect_mac(msg)
  return msg:match("OnDisassoc.-ta=(%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)") or msg:match("OnDeAuth.-ta=(%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)")
end

return M

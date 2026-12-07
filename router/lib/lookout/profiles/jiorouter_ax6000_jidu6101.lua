-- JioRouter AX6000 (JIDU6101): MediaTek MT7986A, 512 MB RAM, supported by OpenWrt from 25.12.
-- A registry-only profile (plan 16.11): data, no probe pins and no vendor code. It works in
-- generic mode; the entry exists so the doctor can name the router and docs/hardware.md lists it.
-- Fill `tested` once the router has run lookout (the doctor then says "exact" instead of "family").
return {
  id = "jiorouter-ax6000-jidu6101",
  name = "JioRouter AX6000 (JIDU6101)",
  vendor_name = "JioRouter", soc = "MediaTek MT7986A",
  -- board_name from the OpenWrt device tree (unverified until the router arrives) and the model
  -- string seen in the synthetic fixture (tests/fixtures/generic/jio-*)
  match = {
    { board_name = "jiorouter,ax6000-jidu6101" },
    { board_name = "jio,jidu6101" },
    { model = "^JioRouter AX6000" },
  },
  family = { target = "mediatek/filogic" },   -- gives "family" confidence to untested siblings
  firmware = { openwrt = ">=25.12" },
  extends = "generic",
  board = { model = "JioRouter AX6000 (JIDU6101)", soc = "MediaTek MT7986A", fw = "OpenWrt" },
  install = { "apk" },
  tested = {},
  features = { wifi = "expected", wired = "expected", flow_bytes = "to-measure", crash = "expected", usb = "expected" },
  status = "untested",
  notes = "Supported by OpenWrt from 25.12. Per-app byte figures with hardware offload (WED) are to be measured on the device "
       .. "(plan section 13); until then lookout measures byte coverage at run time.",
}

# Lookout

Help someone understand and control their home network from the router they already own.
Keep the dashboard useful without a cloud account. Protect connectivity, privacy and the
router's limited memory, storage and CPU.

## Working on the project

- Read the relevant parts of [the developer notes](docs/dev-notes.md) and the
  [state contract](docs/schema.md). Keep router differences in the probes and normalize
  readings once. The dashboard reads state through `router/www/model.js`.
- Reproduce the problem before fixing it. Check the same failure across views and on
  both stock OpenWrt and vendor firmware. Identify what still needs physical hardware.
- Make small, reviewable changes. Get an independent critique for design rounds or
  hardware you cannot test. Ship the chosen design by default.
- Keep user-facing copy, release notes and PR titles free of design references.
  Update affected pages under `docs-site/content/docs/` with the change.
- Commit, push or publish only when asked.

## Dashboard

Read [the UI guide](docs/ui-smells.md) before changing a screen. Plain HTML, CSS and
JavaScript ship directly. Add new files to `packaging/manifest`. The staging script
versions scripts and styles. Shared styles in `design.css` load last. Check local
overrides in `index.html` and `views.css`, especially in dark mode.

## Verification

- Start `python3 dev/mock.py 8765` with sign-in key `devkey`. Also check `--empty`.
  Compare before and after at 390 and 1440 px in both themes. Keep screenshots outside
  git. Use `dev/shoot-readme.sh` for redacted release images.
- Run `node dev/test-ui.mjs`, `python3 dev/contract_test.py`, `python3 dev/check-schema.py`
  and `bash dev/check-names.sh`. The full suite, `dev/test.sh`, uses both OpenWrt images.
- For docs run `cd docs-site && bun run build && bun run types:check`.

// lookout history Worker: serves the router's daily summaries from Turso at <host>/lt/*.
// Your own values come from the environment, so nothing personal lives in the repo:
//   LOOKOUT_HOST=dash.example.com            the hostname the dashboard is served on (behind Access)
//   LOOKOUT_ZONE=example.com                 its zone
//   LOOKOUT_ACCESS_TEAM=team.cloudflareaccess.com
//   LOOKOUT_ACCESS_AUD=<the Access application's AUD tag>
//   LOOKOUT_ROUTER=<router id>               optional: which router's rows to show when the database
//                                            (layout 2) holds several; default: the newest one
// Secrets (TURSO_URL, TURSO_TOKEN) go in a .env file passed with --secrets-file.
import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`set ${k} (see cloudflare.config.ts)`); return v; };

export default defineConfig({
  worker: {
    name: "lookout-history",
    entrypoint,
    compatibilityDate: "2026-11-01",
    workersDev: false,
    triggers: [triggers.fetch({ pattern: `${need("LOOKOUT_HOST")}/lt/*`, zone: need("LOOKOUT_ZONE") })],
    env: {
      ACCESS_TEAM: bindings.text(need("LOOKOUT_ACCESS_TEAM")),
      ACCESS_AUD: bindings.text(need("LOOKOUT_ACCESS_AUD")),
      ...(process.env.LOOKOUT_ROUTER ? { LOOKOUT_ROUTER: bindings.text(process.env.LOOKOUT_ROUTER) } : {}),
      TURSO_URL: bindings.secret(),
      TURSO_TOKEN: bindings.secret(),
    },
  },
});

import { defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "pastille",
    compatibilityDate: "2026-11-01",
    entrypoint,
    exports: {
      // Un groupe d'amis = un Durable Object avec sa propre petite base SQLite.
      Group: exports.durableObject({ storage: "sqlite" }),
    },
  },
});

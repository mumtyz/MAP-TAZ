import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** API-level integration tests: real server actions against PostgREST + Postgres. Run through tests/integration/run_api.sh. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["tests/integration/**/*.test.ts"], testTimeout: 30_000, fileParallelism: false },
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Component tests are .tsx; vitest transforms them with esbuild, which
    // picks up `jsx` from tsconfig.json. Logic tests stay plain .ts.
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});

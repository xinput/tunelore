import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    env: {
      CLIENT_ENDPOINT: "http://localhost:3000",
      API_ENDPOINT: "http://localhost:8080",
      SPOTIFY_PUBLIC: "test",
      SPOTIFY_SECRET: "test",
      LOG_LEVEL: "error",
    },
    testTimeout: 30000,
    hookTimeout: 120000,
  },
});

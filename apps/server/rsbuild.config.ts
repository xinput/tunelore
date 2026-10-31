import { defineConfig } from "@rsbuild/core";

export default defineConfig({
  // sharp loads a native binary per platform, which cannot be bundled; the
  // production image installs it next to the build.
  output: { distPath: "./build", target: "node", externals: ["sharp"] },
});

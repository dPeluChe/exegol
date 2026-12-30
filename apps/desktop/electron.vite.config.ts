import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import { visualizer } from "rollup-plugin-visualizer";

const ANALYZE = process.env.ANALYZE === "1";
// T237: test builds use React's profiling bundle so the render monitor can time each region
const PROFILING = process.env.EXEGOL_REACT_PROFILING === "1";
const { version } = JSON.parse(readFileSync(resolve("package.json"), "utf-8"));

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    define: { __EXEGOL_VERSION__: JSON.stringify(version) },
    resolve: {
      alias: {
        "@main": resolve("src/main"),
      },
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve("src/main/index.ts"),
          "pty-subprocess": resolve("src/main/terminal/pty-subprocess.ts"),
          "pty-sidecar-entry": resolve("src/main/terminal/pty-sidecar-entry.ts"),
          "exegol-mcp-shim-bin": resolve("src/main/mcp/exegol-mcp-shim-bin.ts"),
          "exegol-claim-guard-bin": resolve("src/main/mcp/exegol-claim-guard-bin.ts"),
          "exegol-agent-bin": resolve("src/main/mcp/exegol-agent-bin.ts"),
          "dictation-engine": resolve("src/main/dictation/engine-entry.ts"),
          "speech-engine": resolve("src/main/speech/tts-entry.ts"),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {
    plugins: [
      react(),
      tailwindcss(),
      ...(ANALYZE
        ? [
            visualizer({
              filename: "dist/bundle-stats.html",
              open: false,
              gzipSize: true,
              brotliSize: true,
              template: "treemap",
            }),
          ]
        : []),
    ],
    define: { __REACT_PROFILING__: JSON.stringify(PROFILING) },
    resolve: {
      alias: [
        { find: "@renderer", replacement: resolve("src/renderer") },
        { find: "@exegol/shared", replacement: resolve("../../packages/shared/src") },
        { find: "@exegol/ui", replacement: resolve("../../packages/ui/src") },
        ...(PROFILING ? [{ find: /^react-dom$/, replacement: "react-dom/profiling" }] : []),
      ],
    },
    build: {
      target: "chrome134",
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            // Vite's preload helper lands in the first chunk that uses it: it sat in monaco, so
            // index.js imported (and preloaded) all 8 MB of monaco at startup just to get it.
            // The monaco rule stays: without it Rollup merged monaco into streamdown's lazy mermaid chunk
            if (id.includes("vite/preload-helper") || id.includes("commonjsHelpers"))
              return "runtime";
            if (id.includes("node_modules/@xterm/")) return "xterm";
            if (
              id.includes("node_modules/monaco-editor") ||
              id.includes("node_modules/@monaco-editor/")
            ) {
              return "monaco";
            }
            if (
              id.includes("node_modules/react/") ||
              id.includes("node_modules/react-dom/") ||
              id.includes("node_modules/scheduler/")
            ) {
              return "react-vendor";
            }
            if (id.includes("node_modules/@radix-ui/")) return "radix";
            if (id.includes("node_modules/@trpc/") || id.includes("node_modules/@tanstack/"))
              return "trpc";
            return undefined;
          },
        },
      },
    },
    esbuild: {
      drop: ["debugger"],
      pure: ["console.debug", "console.info", "console.trace"],
    },
  },
});

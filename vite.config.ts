import { defineConfig } from "vite";
export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    // Ignore generated reports, office lock files and the Python environment.
    watch: {
      ignored: [
        "**/.venv/**",
        "**/tmp/**",
        "**/test-results/**",
        "**/docs/**",
        "**/*.tmp",
        "**/~$*",
      ],
    },
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
});

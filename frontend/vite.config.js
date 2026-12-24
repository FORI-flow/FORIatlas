import { defineConfig } from "vite";
const target = process.env.ATLAS_API === '/' ? 'http://127.0.0.1:8000' : (process.env.ATLAS_API || 'http://127.0.0.1:8787');
export default defineConfig({
  server: { proxy: { "/api": target, "/r/": target, "/register": target } },
  define: { __DEMO__: JSON.stringify(!process.env.ATLAS_API) },
});

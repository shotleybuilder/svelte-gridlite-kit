import { sertantaiConfig } from "./sertantai/config";

// The Sertantai fleet's e2e config (sertantai-hub devkit/e2e/README.md): Playwright
// pinned exactly, Firefox by default, one worker, local only (not in CI).
// Start the demo by hand first: `pnpm prepare:core && pnpm dev --port 5199`.
// Env:
//   PW_BROWSER          firefox (default) | chromium
//   PLAYWRIGHT_BASE_URL the demo's URL (default http://localhost:5199)
//   SCREENS_DIR         write review screenshots here (outside the repo)
export default sertantaiConfig({ port: 5199, testDir: "./specs" });

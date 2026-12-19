// Launches Chromium through playwright-core. Uses PLAYWRIGHT_CHROMIUM if set,
// otherwise the browser playwright-core expects, otherwise any cached Playwright Chromium.
import { chromium } from 'playwright-core';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function cachedChromium() {
  const base = join(homedir(), 'Library/Caches/ms-playwright');
  if (!existsSync(base)) return undefined;
  const dirs = readdirSync(base).filter((d) => d.startsWith('chromium_headless_shell-') || d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    for (const rel of ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-linux/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell']) {
      const p = join(base, d, rel);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

export async function launch() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM || (existsSync(chromium.executablePath()) ? undefined : cachedChromium());
  return chromium.launch({ executablePath });
}

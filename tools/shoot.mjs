// Renders the entry's screenshots from the game itself: each scene in shots.json is opened in
// headless Chrome (a real WebGL render), waited for window.__shotReady, and captured as JPEG.
// Run: node tools/shoot.mjs
import { launch, navigate, waitFor, screenshotJpeg } from './cdp.mjs';
import { readFileSync, mkdirSync, statSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const scenes = JSON.parse(readFileSync(new URL('../shots.json', import.meta.url), 'utf8'));
const gameUrl = new URL('../game/index.html', import.meta.url).href;
const outDir = new URL('../screenshots/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const browser = await launch({ width: 1280, height: 720 });
let failures = 0;
try {
  for (const scene of scenes) {
    await navigate(browser, gameUrl + scene.query);
    await waitFor(browser, 'window.__shotReady === true', 30000);
    await sleep(350);
    const path = outDir + scene.name;
    await screenshotJpeg(browser, path, 92);
    const size = statSync(path).size;
    const state = await browser.evaluate(`({ mode: window.__game.mode, up: window.__game.api.gravityUp(), alt: Math.round(window.__game.player.y), shards: window.__game.api.shards(), errors: window.__game.errors })`);
    console.log(`${scene.name}  ${(size / 1024).toFixed(1)} KiB  mode=${state.mode} gravityUp=${state.up} alt=${state.alt} errors=${state.errors.length}`);
    if (size > 262144 || state.errors.length) failures++;
  }
} finally {
  await browser.close();
}
console.log(failures === 0 ? 'screenshots ok' : 'screenshots had problems');
process.exit(failures === 0 ? 0 : 1);

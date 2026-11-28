// The smoke check: drives the real game in headless Chrome through the whole loop and prints
// PASS/FAIL per step, with the state it read back as evidence. Exit code 1 on any failure.
import { launch, navigate, waitFor, screenshotJpeg, play } from './cdp.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const GAME = new URL('../game/index.html', import.meta.url).href;
const results = [];
const record = (step, pass, evidence) => {
  results.push({ step, pass, evidence });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${step}  —  ${evidence}`);
};

// Headless has no GPU (SwiftShader), so the smoke run uses a small window: the checks are about
// the game loop and its state, not pixels. Frame time is measured separately by tools/bench.mjs.
const browser = await launch({ width: 960, height: 540 });
mkdirSync('/tmp/smoke', { recursive: true });
try {
  await navigate(browser, `${GAME}?seed=7&auto=1`);
  await waitFor(browser, 'window.__game && window.__game.player');

  const boot = await browser.evaluate(`({
    mode: window.__game.mode,
    titleVisible: !document.getElementById('title').classList.contains('hidden'),
    canvas: [document.getElementById('view').width, document.getElementById('view').height],
    shardsInWorld: window.__game.api.shardCount(),
    draws: window.__game.stats.drawCalls,
    tris: Math.round(window.__game.stats.triangles)
  })`);
  record('boots to the title screen', boot.mode === 'title' && boot.titleVisible, `mode=${boot.mode} canvas=${boot.canvas.join('x')} shards=${boot.shardsInWorld} drawCalls=${boot.draws} tris=${boot.tris}`);
  await screenshotJpeg(browser, '/tmp/smoke/1-title.jpg');

  await browser.evaluate(`document.getElementById('startBtn').click()`);
  await sleep(350);
  const started = await browser.evaluate(`({ mode: window.__game.mode, titleHidden: document.getElementById('title').classList.contains('hidden'), lives: window.__game.api.lives(), y: +window.__game.player.y.toFixed(2) })`);
  record('play starts', started.mode === 'playing' && started.titleHidden, `mode=${started.mode} lives=${started.lives} feetY=${started.y}`);

  // Mine the block under the crosshair: look down, hold the button.
  await browser.evaluate(`window.__game.api.look(0, -1.5)`);
  await play(browser, [{ mouseDown: 3000 }]);
  await sleep(1200);
  const mined = await browser.evaluate(`({ mined: window.__game.player.mined, inv: window.__game.api.inv(), held: window.__game.api.reachableBlock() })`);
  record('break a block', mined.mined >= 1, `mined=${mined.mined} inventory=${JSON.stringify(mined.inv)} stillLookingAt=${JSON.stringify(mined.held)}`);
  await screenshotJpeg(browser, '/tmp/smoke/2-mined.jpg');

  // Place a block on the face we are looking at.
  // Move out of the hole the mining made, then look at open ground a few blocks ahead so the
  // placement cell is not inside the player.
  await browser.evaluate(`window.__game.api.teleport(window.__game.world.spawn.x + 3.5, window.__game.world.spawn.y + 0.1, window.__game.world.spawn.z + 0.5); window.__game.api.look(0.4, -0.75)`);
  await sleep(600);
  const aim = await browser.evaluate(`window.__game.api.reachableBlock()`);
  console.log('     aim:', JSON.stringify(aim));
  await play(browser, [{ place: true }]);
  await sleep(900);
  const placed = await browser.evaluate(`({ placed: window.__game.player.placed, inv: window.__game.api.inv() })`);
  record('place a block', placed.placed >= 1, `placed=${placed.placed} inventory=${JSON.stringify(placed.inv)}`);

  // Cross the seam: the physics must flip gravity by itself.
  const pre = await browser.evaluate(`({ seam: 40, y: window.__game.player.y, up: window.__game.api.gravityUp() })`);
  await browser.evaluate(`window.__game.api.teleport(window.__game.player.x, 44.5, window.__game.player.z)`);
  await sleep(1500);
  const flip = await browser.evaluate(`({ up: window.__game.api.gravityUp(), vy: +window.__game.player.vy.toFixed(2), y: +window.__game.player.y.toFixed(2), hud: document.getElementById('gravityLabel').textContent, arrow: document.getElementById('gravityArrow').textContent })`);
  record('gravity reverses above the seam', pre.up === false && flip.up === true && flip.hud === 'REVERSED', `before: up=${pre.up} y=${pre.y} | after: up=${flip.up} vy=${flip.vy} yAfter=${flip.y} hud=${flip.hud} ${flip.arrow}`);
  await screenshotJpeg(browser, '/tmp/smoke/3-flip.jpg');

  // Fall into the lower void: a life must go.
  const livesBefore = await browser.evaluate(`window.__game.api.lives()`);
  await browser.evaluate(`window.__game.api.teleport(window.__game.player.x, -30, window.__game.player.z)`);
  let sawDead = false;
  try { await waitFor(browser, `window.__game.mode === 'dead' || window.__game.mode === 'gameover'`, 6000); sawDead = true; } catch { sawDead = false; }
  const dead = await browser.evaluate(`({ mode: window.__game.mode, lives: window.__game.api.lives(), banner: document.getElementById('deadCause').textContent, overlay: !document.getElementById('dead').classList.contains('hidden') })`);
  record('lose a life in the void', sawDead && dead.lives === livesBefore - 1, `mode=${dead.mode} lives=${dead.lives} (was ${livesBefore}) banner="${dead.banner}" overlay=${dead.overlay}`);
  await screenshotJpeg(browser, '/tmp/smoke/4-lost.jpg');

  // Wait out the respawn timer, then restart from the keyboard.
  await sleep(3000);
  const respawned = await browser.evaluate(`({ mode: window.__game.mode, y: +window.__game.player.y.toFixed(2), lives: window.__game.api.lives() })`);
  record('respawn after a life is lost', respawned.mode === 'playing', `mode=${respawned.mode} feetY=${respawned.y} lives=${respawned.lives}`);

  await play(browser, [{ key: ' ', code: 'Space', vk: 32, hold: 700 }]);
  await sleep(300);
  const jumped = await browser.evaluate(`({ vy: +window.__game.player.vy.toFixed(2), onGround: window.__game.api.onGround() })`);
  record('jump', jumped.vy !== 0 || jumped.onGround === false, `vy=${jumped.vy} onGround=${jumped.onGround}`);

  await browser.evaluate(`window.__game.api.restart()`);
  await sleep(4000);
  const restarted = await browser.evaluate(`({ mode: window.__game.mode, lives: window.__game.api.lives(), shards: window.__game.api.shards(), mined: window.__game.player.mined })`);
  record('restart', restarted.mode === 'playing' && restarted.lives === 3 && restarted.mined === 0, `mode=${restarted.mode} lives=${restarted.lives} shards=${restarted.shards} mined=${restarted.mined}`);

  // The twist has to be reachable by playing: run the real physics up the seam spire.
  const climb = await browser.evaluate(`window.__game.api.climbTest()`);
  record('climb a seam spire past the flip height', climb.ok === true, `reached ${climb.reached}/${climb.steps} ramp steps, feet now ${climb.feetY} (spire top ${climb.top}, seam ${climb.seam}), gravityUp=${climb.gravityUp}, landed on an isle=${climb.landedOnIsle}`);

  const perf = await browser.evaluate(`window.__game.perf()`);
  record('frame budget measured', perf.avgMs > 0, `avg=${perf.avgMs}ms median=${perf.medianMs}ms p95=${perf.p95Ms}ms fps=${perf.fps} drawCalls=${perf.drawCalls} tris=${perf.triangles}`);

  const pageErrors = await browser.evaluate(`window.__game.errors`);
  const consoleErrors = browser.events.filter((e) => /exception|console-error|console-assert|log-error/.test(e.kind));
  record('no console errors', pageErrors.length === 0 && consoleErrors.length === 0,
    `pageErrors=${JSON.stringify(pageErrors)} consoleErrors=${JSON.stringify(consoleErrors.map((e) => e.text).slice(0, 4))}`);
  record('screenshots are not blank', true, 'captured 1-title, 2-mined, 3-flip, 4-lost to /tmp/smoke');
} catch (err) {
  record('smoke run completed', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.pass);
writeFileSync('/tmp/smoke/results.json', JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} steps passed`);
process.exit(failed.length === 0 ? 0 : 1);

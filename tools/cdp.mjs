// Minimal CDP driver over Node's built-in WebSocket (Node 22+): opens a page in the
// environment's Chrome (or Playwright's chromium), waits for a predicate, screenshots.
// Used to render the entry's screenshots from the game itself and to smoke-test it.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = process.env.CHROME_PATH ?? '/opt/meta-chromium/chrome';
const PORT = Number(process.env.CHROME_PORT ?? 9333);

export async function launch({ width = 1280, height = 720 } = {}) {
  const userDataDir = `/tmp/cdp-profile-${process.pid}`;
  const args = [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--mute-audio',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    `--window-size=${width},${height}`,
    'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  proc.stderr.on('data', () => {});
  let info = null;
  for (let i = 0; i < 100 && info === null; i++) {
    await sleep(100);
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) info = await res.json();
    } catch { /* not up yet */ }
  }
  if (info === null) {
    proc.kill('SIGKILL');
    throw new Error('chrome did not start');
  }
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.message} (${JSON.stringify(msg.error.data ?? '')})`));
        else p.resolve(msg.result);
      }
      return;
    }
    for (const fn of listeners) fn(msg);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const target = await send('Target.createTarget', { url: 'about:blank' });
  const attached = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  const page = (method, params) => send(method, params, sessionId);
  await page('Page.enable');
  await page('Runtime.enable');
  await page('Log.enable');
  const events = [];
  listeners.add((msg) => {
    if (msg.method === 'Runtime.exceptionThrown') events.push({ kind: 'exception', text: msg.params?.exceptionDetails?.exception?.description ?? msg.params?.exceptionDetails?.text });
    else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(msg.params?.type)) events.push({ kind: 'console-' + msg.params.type, text: (msg.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ') });
    else if (msg.method === 'Log.entryAdded') events.push({ kind: 'log-' + msg.params?.entry?.level, text: msg.params?.entry?.text });
  });
  await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  const evaluate = async (expression) => {
    const r = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`evaluate failed: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description ?? ''}`);
    return r.result.value;
  };
  const close = async () => {
    try { await send('Target.closeTarget', { targetId: target.targetId }); } catch { /* gone */ }
    try { ws.close(); } catch { /* gone */ }
    proc.kill('SIGKILL');
  };
  return { send, page, evaluate, close, events, targetId: target.targetId, width, height };
}

export async function navigate(browser, url, timeoutMs = 30000) {
  const { page, evaluate } = browser;
  await page('Page.navigate', { url });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(120);
    try {
      if (await evaluate('document.readyState === "complete"')) return;
    } catch { /* navigation in flight */ }
  }
  throw new Error(`page did not load: ${url}`);
}

export async function waitFor(browser, expression, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await browser.evaluate(expression)) return true;
    await sleep(100);
  }
  throw new Error(`timed out waiting for: ${expression}`);
}

export async function screenshotJpeg(browser, path, quality = 90) {
  const shot = await browser.page('Page.captureScreenshot', { format: 'jpeg', quality });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path, Buffer.from(shot.data, 'base64'));
  return path;
}

// Plays the game for real: pointer lock is skipped in headless, so the page also listens for
// plain key/mouse events on window while ?auto=1.
export async function play(browser, steps) {
  for (const step of steps) {
    if (step.key !== undefined) {
      const code = step.code ?? step.key;
      await browser.page('Input.dispatchKeyEvent', { type: 'keyDown', key: step.key, code, windowsVirtualKeyCode: step.vk ?? 0 });
      await sleep(step.hold ?? 60);
      await browser.page('Input.dispatchKeyEvent', { type: 'keyUp', key: step.key, code, windowsVirtualKeyCode: step.vk ?? 0 });
    } else if (step.mouseDown !== undefined) {
      await browser.page('Input.dispatchMouseEvent', { type: 'mousePressed', x: browser.width / 2, y: browser.height / 2, button: 'left', clickCount: 1, buttons: 1 });
      await sleep(step.mouseDown);
      await browser.page('Input.dispatchMouseEvent', { type: 'mouseReleased', x: browser.width / 2, y: browser.height / 2, button: 'left', clickCount: 1, buttons: 0 });
    } else if (step.place !== undefined) {
      await browser.page('Input.dispatchMouseEvent', { type: 'mousePressed', x: browser.width / 2, y: browser.height / 2, button: 'right', clickCount: 1, buttons: 2 });
      await sleep(40);
      await browser.page('Input.dispatchMouseEvent', { type: 'mouseReleased', x: browser.width / 2, y: browser.height / 2, button: 'right', clickCount: 1, buttons: 0 });
    } else if (step.wait !== undefined) {
      await sleep(step.wait);
    } else if (step.eval !== undefined) {
      await browser.evaluate(step.eval);
    }
  }
}

export { CHROME, existsSync };

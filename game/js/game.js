// The game itself: boot, input, the voxel ray the pick uses, mining and building, the state machine
// (title / playing / dead / gameover / win) and the screenshot staging hook.
window.SF = window.SF || {};
SF.game = (function () {
  const cfg = SF.config;
  const B = SF.blocks;

  const params = new URLSearchParams(location.search);
  const shotName = params.get('shot');
  const seed = Number(params.get('seed') || cfg.seed) || cfg.seed;
  const auto = params.get('auto') === '1';
  const benchFrames = Number(params.get('bench') || 0);

  let world = null;
  let player = null;
  let mode = 'title';
  let started = false;
  let breaking = false;
  let breakProgress = 0;
  let breakTargetKey = '';
  const keys = new Set();
  const errors = [];
  const frameTimes = [];
  let lastTime = 0;
  let respawnTimer = null;
  let hudTick = 0;

  const camera = { yaw: 0, pitch: 0, eye: [0, 0, 0] };

  function fail(err) {
    errors.push(String(err && err.stack ? err.stack : err));
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;padding:12px;background:#3a0d0d;color:#ffd9d9;font:14px monospace;z-index:99;white-space:pre-wrap';
    box.textContent = 'Skyfall Isles hit an error: ' + String(err && err.message ? err.message : err);
    document.body.appendChild(box);
  }

  function readInput() {
    return {
      forward: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
      strafe: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
      jump: keys.has('Space'),
      sprint: keys.has('ShiftLeft') || keys.has('ShiftRight')
    };
  }

  // ---- the voxel ray: Amanatides & Woo, used for both mining and building ----
  function raycast(origin, dir, maxDist) {
    let x = Math.floor(origin[0]), y = Math.floor(origin[1]), z = Math.floor(origin[2]);
    const stepX = dir[0] > 0 ? 1 : -1, stepY = dir[1] > 0 ? 1 : -1, stepZ = dir[2] > 0 ? 1 : -1;
    const tDeltaX = dir[0] === 0 ? Infinity : Math.abs(1 / dir[0]);
    const tDeltaY = dir[1] === 0 ? Infinity : Math.abs(1 / dir[1]);
    const tDeltaZ = dir[2] === 0 ? Infinity : Math.abs(1 / dir[2]);
    let tMaxX = dir[0] === 0 ? Infinity : ((stepX > 0 ? x + 1 - origin[0] : origin[0] - x) * tDeltaX);
    let tMaxY = dir[1] === 0 ? Infinity : ((stepY > 0 ? y + 1 - origin[1] : origin[1] - y) * tDeltaY);
    let tMaxZ = dir[2] === 0 ? Infinity : ((stepZ > 0 ? z + 1 - origin[2] : origin[2] - z) * tDeltaZ);
    let normal = [0, 0, 0];
    for (let i = 0; i < 96; i++) {
      if (world.isSolid(x, y, z)) return { x, y, z, nx: normal[0], ny: normal[1], nz: normal[2], id: world.get(x, y, z) };
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        if (tMaxX > maxDist) break;
        x += stepX; normal = [-stepX, 0, 0]; tMaxX += tDeltaX;
      } else if (tMaxY < tMaxZ) {
        if (tMaxY > maxDist) break;
        y += stepY; normal = [0, -stepY, 0]; tMaxY += tDeltaY;
      } else {
        if (tMaxZ > maxDist) break;
        z += stepZ; normal = [0, 0, -stepZ]; tMaxZ += tDeltaZ;
      }
    }
    return null;
  }

  function lookDir() {
    const cp = Math.cos(camera.pitch);
    return [-Math.sin(camera.yaw) * cp, Math.sin(camera.pitch), -Math.cos(camera.yaw) * cp];
  }

  function mine(hit) {
    const id = world.get(hit.x, hit.y, hit.z);
    if (id === B.AIR) return;
    world.set(hit.x, hit.y, hit.z, B.AIR);
    player.mined += 1;
    player.score += cfg.scorePerBlock;
    if (B.isShard(id)) {
      player.shards += 1;
      player.score += cfg.scorePerShard;
      SF.audio.play('shard');
      if (player.shards >= cfg.shardsToWin) win();
    } else if (B.treasure(id)) {
      player.score += B.treasure(id);
      SF.audio.play('treasure');
    } else {
      SF.audio.play('break');
    }
    const drop = B.drop(id);
    if (drop && B.placeable.includes(drop)) player.inv[drop] = (player.inv[drop] || 0) + 1;
  }

  function blocksPlayer(bx, by, bz) {
    const r = cfg.playerRadius;
    return (
      bx + 1 > player.x - r && bx < player.x + r &&
      bz + 1 > player.z - r && bz < player.z + r &&
      by + 1 > player.y && by < player.y + cfg.playerHeight
    );
  }

  function place(hit) {
    if (!hit) return false;
    const id = B.placeable[player.selected];
    if (!id || (player.inv[id] || 0) <= 0) return false;
    const bx = hit.x + hit.nx, by = hit.y + hit.ny, bz = hit.z + hit.nz;
    if (world.get(bx, by, bz) !== B.AIR) return false;
    if (blocksPlayer(bx, by, bz)) return false;
    world.set(bx, by, bz, id);
    player.inv[id] -= 1;
    player.placed += 1;
    player.score += 1;
    SF.audio.play('place');
    return true;
  }

  function setMode(next) {
    mode = next;
    SF.hud.show(next === 'playing' ? null : next);
    if (mode !== 'playing' && document.pointerLockElement) document.exitPointerLock();
  }

  function loseLife(cause) {
    if (mode !== 'playing') return;
    player.lives -= 1;
    player.cause = cause || player.cause;
    SF.audio.play('hurt');
    SF.hud.flash(0.9);
    breaking = false;
    breakProgress = 0;
    if (player.lives <= 0) {
      SF.hud.el.overCause.textContent = player.cause;
      SF.hud.el.overScore.textContent = `${player.shards} shards · ${player.mined} blocks mined · score ${player.score}`;
      setMode('gameover');
      return;
    }
    SF.hud.el.deadCause.textContent = player.cause;
    SF.hud.el.deadCount.textContent = `${player.lives} ${player.lives === 1 ? 'life' : 'lives'} left`;
    setMode('dead');
    if (respawnTimer) clearTimeout(respawnTimer);
    respawnTimer = setTimeout(() => {
      respawnTimer = null;
      if (mode !== 'dead') return;
      spawnPlayer();
      setMode('playing');
    }, cfg.respawnDelay * 1000);
  }

  function win() {
    SF.audio.play('win');
    SF.hud.el.winCause.textContent = `You gathered ${cfg.shardsToWin} aurora shards and ${player.mined} blocks of rock.`;
    SF.hud.el.winScore.textContent = `Score ${player.score} · ${player.placed} blocks placed · ${player.lives} ${player.lives === 1 ? 'life' : 'lives'} left`;
    setMode('win');
  }

  function spawnPlayer() {
    const fresh = SF.player.create(world);
    const keep = { inv: player ? player.inv : {}, selected: player ? player.selected : 0 };
    player.x = fresh.x; player.y = fresh.y; player.z = fresh.z;
    player.vx = 0; player.vy = 0; player.vz = 0;
    player.gravityUp = fresh.gravityUp;
    player.onGround = false;
    player.inv = keep.inv;
    player.selected = keep.selected;
  }

  function restart() {
    if (respawnTimer) { clearTimeout(respawnTimer); respawnTimer = null; }
    buildWorld();
    player = SF.player.create(world);
    camera.yaw = player.yaw = 0;
    camera.pitch = player.pitch = 0.12;
    breaking = false;
    breakProgress = 0;
    SF.hud.show(null);
    mode = 'playing';
    SF.audio.play('start');
    if (!auto) requestLock();
  }

  function buildWorld() {
    world = SF.world.create(seed);
    SF.renderer.buildWorld(world);
  }

  function requestLock() {
    const canvas = document.getElementById('view');
    if (canvas && canvas.requestPointerLock) canvas.requestPointerLock();
  }

  // ---- per-frame work ----
  function tick(dt, wallDt) {
    const digDt = Math.min(0.25, wallDt === undefined ? dt : wallDt);
    SF.renderer.flushDirty();
    const hit = mode === 'playing' && started ? raycast(camera.eye, lookDir(), cfg.mineReach) : null;

    if (mode === 'playing' && started) {
      const events = SF.player.update(player, world, readInput(), dt);
      for (const e of events) {
        if (e === 'jump') SF.audio.play('jump');
        else if (e === 'flip') SF.audio.play('flip');
        else if (e === 'land') SF.audio.play('step');
        else if (e === 'void') loseLife(player.cause);
      }
      if (mode === 'playing' && player.onGround && (Math.abs(player.vx) + Math.abs(player.vz)) > 0.5) {
        hudTick += dt;
        if (hudTick > 0.34) { hudTick = 0; SF.audio.play('step'); }
      } else {
        hudTick = 0.34;
      }

      // mining: hold on one block to break it, moving off it resets the dig
      if (breaking && hit) {
        const key = hit.x + ',' + hit.y + ',' + hit.z;
        if (key !== breakTargetKey) { breakTargetKey = key; breakProgress = 0; }
        breakProgress += digDt / B.breakTime(hit.id);
        if (breakProgress >= 1) {
          mine(hit);
          breakProgress = 0;
          breakTargetKey = '';
        }
      } else {
        breakProgress = 0;
        breakTargetKey = '';
      }
      SF.hud.setBreak(breakProgress, !!hit);
    } else {
      SF.hud.setBreak(0, false);
    }

    camera.yaw = player.yaw;
    camera.pitch = player.pitch;
    camera.eye = SF.player.eye(player);
    SF.hud.update(player);
    SF.renderer.render(camera);
  }

  function loop(now) {
    const raw = lastTime ? (now - lastTime) / 1000 : 1 / 60;
    lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, raw));
    try {
      tick(dt, raw);
    } catch (err) {
      fail(err);
      return;
    }
    frameTimes.push(raw * 1000);
    if (frameTimes.length > 180) frameTimes.shift();
    requestAnimationFrame(loop);
  }

  // ---- screenshot staging: one deterministic frame, then __shotReady ----
  function renderShot() {
    const next = SF.shots.stage(shotName, { world, player, camera });
    if (shotName === 'lose') {
      SF.hud.el.deadCause.textContent = 'You fell out of the isles, down into the open void.';
      SF.hud.el.deadCount.textContent = '2 lives left';
    }
    mode = next;
    started = true;
    SF.hud.show(next === 'playing' ? null : next);
    camera.yaw = player.yaw;
    camera.pitch = player.pitch;
    camera.eye = SF.player.eye(player);
    SF.hud.update(player);
    SF.hud.setBreak(0, false);
    SF.renderer.flushDirty();
    SF.renderer.render(camera);
    document.documentElement.setAttribute('data-shot', shotName || '');
    window.__shotReady = true;
  }

  function bindInput() {
    const canvas = document.getElementById('view');
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') e.preventDefault();
      keys.add(e.code);
      if (mode !== 'playing' && (e.code === 'KeyR' || (e.code === 'Space' && mode !== 'title'))) {
        restart();
        return;
      }
      if (e.code === 'KeyR' && mode === 'playing') { restart(); return; }
      if (/^Digit[1-9]$/.test(e.code)) {
        const i = Number(e.code.slice(5)) - 1;
        if (i >= 0 && i < B.placeable.length) player.selected = i;
      }
    });
    window.addEventListener('keyup', (e) => keys.delete(e.code));
    window.addEventListener('blur', () => keys.clear());

    canvas.addEventListener('mousedown', (e) => {
      SF.audio.resume();
      if (mode === 'title') return;
      if (mode !== 'playing') { restart(); return; }
      if (!document.pointerLockElement && !auto) requestLock();
      if (e.button === 0) breaking = true;
      if (e.button === 2) {
        const hit = raycast(camera.eye, lookDir(), cfg.mineReach);
        place(hit);
      }
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) breaking = false; });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (mode !== 'playing') return;
      if (document.pointerLockElement !== canvas && !auto) return;
      player.yaw -= e.movementX * cfg.mouseSensitivity;
      player.pitch = Math.max(-cfg.pitchLimit, Math.min(cfg.pitchLimit, player.pitch - e.movementY * cfg.mouseSensitivity));
    });
    document.addEventListener('pointerlockchange', () => {
      canvas.classList.toggle('locked', document.pointerLockElement === canvas);
    });
    document.getElementById('startBtn').addEventListener('click', () => startPlaying());
    document.getElementById('againBtn').addEventListener('click', () => restart());
    document.getElementById('winBtn').addEventListener('click', () => restart());
    window.addEventListener('resize', () => SF.renderer.resize());
  }

  function startPlaying() {
    SF.audio.resume();
    SF.audio.play('start');
    started = true;
    mode = 'playing';
    SF.hud.show(null);
    if (!auto) requestLock();
  }

  function boot() {
    const canvas = document.getElementById('view');
    if (shotName) {
      canvas.width = cfg.shotWidth;
      canvas.height = cfg.shotHeight;
    }
    SF.renderer.init(canvas);
    buildWorld();
    SF.hud.init();
    player = SF.player.create(world);
    camera.yaw = player.yaw = 0;
    camera.pitch = player.pitch = 0.2;
    mode = 'title';
    SF.hud.show('title');
    SF.hud.update(player);
    bindInput();

    if (shotName) {
      started = true;
      renderShot();
      return;
    }
    if (benchFrames > 0) {
      started = true;
      mode = 'playing';
      SF.hud.show(null);
      let n = 0;
      const t0 = performance.now();
      const step = (now) => {
        tick(1 / 60);
        n++;
        if (n < benchFrames) requestAnimationFrame(step);
        else {
          const total = performance.now() - t0;
          window.__bench = { frames: n, msPerFrame: total / n, fps: 1000 / (total / n) };
        }
      };
      requestAnimationFrame(step);
      return;
    }
    requestAnimationFrame(loop);
  }

  // ---- test hooks (used by tools/smoke.mjs; harmless in play) ----
  function hooks() {
    window.__game = {
      get mode() { return mode; },
      get player() { return player; },
      get world() { return world; },
      get errors() { return errors.slice(); },
      get stats() { return SF.renderer.stats; },
      perf() {
        if (!frameTimes.length) return { frames: 0 };
        const sorted = frameTimes.slice().sort((a, b) => a - b);
        const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
        return {
          frames: frameTimes.length,
          avgMs: +avg.toFixed(2),
          medianMs: +sorted[Math.floor(sorted.length / 2)].toFixed(2),
          p95Ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
          fps: +(1000 / avg).toFixed(1),
          drawCalls: SF.renderer.stats.drawCalls,
          triangles: Math.round(SF.renderer.stats.triangles)
        };
      },
      api: {
        start: startPlaying,
        // The camera follows the player in tick(); these two keep them in step at once, so a test
        // can aim and teleport between frames.
        syncCamera() {
          camera.yaw = player.yaw;
          camera.pitch = player.pitch;
          camera.eye = SF.player.eye(player);
        },
        look(yaw, pitch) { player.yaw = yaw; player.pitch = pitch; this.syncCamera(); },
        lookAt(x, y, z) {
          const ex = SF.player.eye(player);
          const dx = x - ex[0], dy = y - ex[1], dz = z - ex[2];
          player.yaw = Math.atan2(-dx, -dz);
          player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
          this.syncCamera();
        },
        teleport(x, y, z) { player.x = x; player.y = y; player.z = z; player.vx = 0; player.vy = 0; player.vz = 0; this.syncCamera(); },
        blockAt: (x, y, z) => world.get(x, y, z),
        setBlock: (x, y, z, id) => world.set(x, y, z, id),
        feet: () => ({ x: player.x, y: player.y, z: player.z }),
        gravityUp: () => player.gravityUp,
        onGround: () => player.onGround,
        shards: () => player.shards,
        lives: () => player.lives,
        inv: () => Object.assign({}, player.inv),
        reachableBlock() {
          const hit = raycast(camera.eye, lookDir(), cfg.mineReach);
          return hit ? { x: hit.x, y: hit.y, z: hit.z,         nx: hit.nx, ny: hit.ny, nz: hit.nz } : null;
        },
        spire() { return world.spires[0]; },
        // Does the spiral ramp really climb? Runs the real player physics, one aim-and-jump per
        // step, and reports how far up it got. This is the fairness proof for reaching the twist.
        climbTest() {
          const s = world.spires[0];
          if (!s || !s.steps) return { ok: false, reason: 'no spire' };
          const start = s.steps[0];
          const save = { x: player.x, y: player.y, z: player.z, yaw: player.yaw, up: player.gravityUp };
          player.x = start.x + 0.5; player.z = start.z + 0.5; player.y = start.y + 1.02;
          player.vx = 0; player.vy = 0; player.vz = 0;
          player.gravityUp = player.y > cfg.seamY;
          player.onGround = true;
          let reached = 0;
          for (let i = 1; i < s.steps.length; i++) {
            const step = s.steps[i];
            for (let f = 0; f < 150; f++) {
              const dx = step.x + 0.5 - player.x, dz = step.z + 0.5 - player.z;
              if (Math.hypot(dx, dz) > 0.35) player.yaw = Math.atan2(-dx, -dz);
              SF.player.update(player, world, { forward: 1, strafe: 0, jump: player.onGround, sprint: false }, 1 / 60);
              if (player.y >= step.y + 0.98 && player.onGround) break;
            }
            if (player.y >= step.y + 0.98) reached++; else break;
            if (player.gravityUp) break;   // the seam takes over: from here the isles pull you up
          }
          // Then walk to the summit and let the flip take over: the player must land on an isle
          // underside, not sail past it into the upper void.
          for (let f = 0; f < 240; f++) {
            const dx = s.x + 0.5 - player.x, dz = s.z + 0.5 - player.z;
            player.yaw = Math.atan2(-dx, -dz);
            SF.player.update(player, world, { forward: 1, strafe: 0, jump: player.onGround, sprint: false }, 1 / 60);
          }
          for (let f = 0; f < 600; f++) SF.player.update(player, world, { forward: 0, strafe: 0, jump: false, sprint: false }, 1 / 60);
          const landedOnIsle = player.gravityUp && player.onGround && player.y > cfg.seamY + 5 && player.y < cfg.voidAbove;
          const result = {
            ok: player.gravityUp && reached >= 4 && landedOnIsle,
            steps: s.steps.length - 1, reached, top: s.top, seam: cfg.seamY,
            feetY: +player.y.toFixed(2), gravityUp: player.gravityUp, landedOnIsle
          };
          player.x = save.x; player.y = save.y; player.z = save.z; player.yaw = save.yaw;
          player.vx = 0; player.vy = 0; player.vz = 0; player.gravityUp = save.up;
          return result;
        },
        shardCount: () => world.countShards(),
        restart,
        mode: () => mode
      }
    };
  }

  window.addEventListener('error', (e) => errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', (e) => errors.push('unhandledrejection: ' + String(e.reason)));

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { try { boot(); hooks(); } catch (err) { fail(err); } });
  } else {
    try { boot(); hooks(); } catch (err) { fail(err); }
  }

  return {
    get mode() { return mode; },
    get world() { return world; },
    get player() { return player; },
    renderShot,
    tick
  };
})();

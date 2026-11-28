// The player: an AABB that walks, jumps and falls in whichever direction gravity currently pulls.
// Anything about "up" is relative to gravity, never hard-coded, so the flip costs one line of state.
window.SF = window.SF || {};
SF.player = (function () {
  const cfg = SF.config;

  function create(world) {
    return {
      x: world.spawn.x, y: world.spawn.y, z: world.spawn.z,
      vx: 0, vy: 0, vz: 0,
      yaw: 0, pitch: 0,
      gravityUp: world.spawn.y > cfg.seamY,
      onGround: false,
      lives: cfg.maxLives,
      shards: 0,
      mined: 0,
      placed: 0,
      score: 0,
      inv: { 1: 6 },
      selected: 0,
      walkPhase: 0,
      cause: ''
    };
  }

  // Is the player box free of solid blocks at this position?
  function free(world, x, y, z) {
    const r = cfg.playerRadius, h = cfg.playerHeight;
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
    const y0 = Math.floor(y + 0.001), y1 = Math.floor(y + h - 0.001);
    const z0 = Math.floor(z - r), z1 = Math.floor(z + r);
    for (let by = y0; by <= y1; by++) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) {
          if (world.isSolid(bx, by, bz)) return false;
        }
      }
    }
    return true;
  }

  function update(p, world, input, dt) {
    const events = [];
    const r = cfg.playerRadius, h = cfg.playerHeight;

    // ---- the twist: above the seam, gravity pulls the other way ----
    const wantsUp = p.y > cfg.seamY;
    if (wantsUp !== p.gravityUp) {
      p.gravityUp = wantsUp;
      p.vy = 0;
      events.push('flip');
    }
    const g = p.gravityUp ? 1 : -1;

    // ---- horizontal walking, relative to where the camera looks ----
    const speed = input.sprint ? cfg.sprintSpeed : cfg.walkSpeed;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    let wx = fx * input.forward + rx * input.strafe;
    let wz = fz * input.forward + rz * input.strafe;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    p.vx = wx * speed;
    p.vz = wz * speed;
    if (wl > 0.01) p.walkPhase += dt * (input.sprint ? 11 : 7.5);

    // ---- jump: always away from gravity ----
    if (input.jump && p.onGround) {
      p.vy = -g * cfg.jumpSpeed;
      p.onGround = false;
      events.push('jump');
    }

    p.vy += g * cfg.gravity * dt;
    p.vy = Math.max(-40, Math.min(40, p.vy));

    // Substep the move so a fast fall can never tunnel through a block.
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(p.vx * dt), Math.abs(p.vy * dt), Math.abs(p.vz * dt)) / 0.3));
    const sdt = dt / steps;
    const wasGround = p.onGround;
    let hitGravitySide = false;
    for (let i = 0; i < steps; i++) {
      const nx = p.x + p.vx * sdt;
      if (free(world, nx, p.y, p.z)) p.x = nx; else p.vx = 0;
      const nz = p.z + p.vz * sdt;
      if (free(world, p.x, p.y, nz)) p.z = nz; else p.vz = 0;
      const ny = p.y + p.vy * sdt;
      if (free(world, p.x, ny, p.z)) {
        p.y = ny;
      } else {
        if ((p.vy > 0) === p.gravityUp) hitGravitySide = true;
        p.vy = 0;
      }
    }
    p.onGround = hitGravitySide;
    if (hitGravitySide && !wasGround) events.push('land');

    // ---- the two voids ----
    if (p.y < cfg.voidBelow) {
      p.cause = 'You fell out of the isles, down into the open void.';
      events.push('void');
    } else if (p.y > cfg.voidAbove) {
      p.cause = 'You fell past the isles and kept going up, forever.';
      events.push('void');
    }

    // Keep the body inside the world's sides.
    const margin = r + 0.01;
    p.x = Math.min(world.sizeX - margin, Math.max(margin, p.x));
    p.z = Math.min(world.sizeZ - margin, Math.max(margin, p.z));
    return events;
  }

  function eye(p) {
    return [p.x, p.y + cfg.eyeHeight, p.z];
  }

  return { create, update, eye, free };
})();

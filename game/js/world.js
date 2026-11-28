// The world: one seeded 96 x 112 x 96 block volume in a flat Uint8Array.
// A warm landmass floats in the void below the seam; cold, upside-down isles hang above it, and
// stepped basalt spires are planted where an isle waits overhead, so the climb always has a landing.
window.SF = window.SF || {};
SF.world = (function () {
  const cfg = SF.config;
  const B = SF.blocks;

  function create(seed) {
    const sx = cfg.sizeX, sy = cfg.sizeY, sz = cfg.sizeZ;
    const data = new Uint8Array(sx * sy * sz);
    const rng = SF.rng;

    const at = (x, y, z) => (y * sz + z) * sx + x;
    const setRaw = (x, y, z, id) => {
      if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return;
      data[at(x, y, z)] = id;
    };
    const getRaw = (x, y, z) => {
      if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return B.AIR;
      return data[at(x, y, z)];
    };

    // --- warm ground: rolling turf over loam, stone, ore and deep umbral rock ---
    const surface = new Int16Array(sx * sz);
    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++) {
        const n = rng.fbm2(x, z, 26, seed + 1);
        const ripple = rng.noise2(x, z, 7, seed + 2);
        let h = cfg.surfaceMin + n * (cfg.surfaceMax - cfg.surfaceMin) + ripple * 3;
        // Cliffs at the rim: the landmass floats, so every edge ends in the void.
        const rim = Math.min(x, sz - 1 - z, sx - 1 - x, z);
        const falloff = Math.min(1, Math.max(0, rim / cfg.edgeFalloff));
        h = cfg.groundBase + (h - cfg.groundBase) * (falloff * falloff);
        h = Math.round(h);
        surface[z * sx + x] = h;
        if (h <= cfg.groundBase + 1) continue;
        for (let y = cfg.groundBase; y <= h; y++) {
          let id = B.STONE;
          if (y === h) id = B.TURF;
          else if (h - y <= 2) id = B.LOAM;
          else if (y <= cfg.groundBase + 3) id = B.UMBRAL;
          else if ((y + Math.floor(rng.noise2(x, z, 33, seed + 9) * 4)) % 13 === 0) id = B.BASALT;
          if (id === B.STONE && rng.hash3(x, y, z, seed + 5) > 0.982 && y < h - 2) id = B.CINDER;
          setRaw(x, y, z, id);
        }
      }
    }

    // --- inverted isles: cold skystone hanging above the seam, bottoms facing down ---
    const islandBottom = new Int16Array(sx * sz);
    const shardCandidates = [];
    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++) {
        const m = rng.fbm2(x, z, cfg.islandScale, seed + 21);
        if (m <= cfg.islandThresh) continue;
        const cover = (m - cfg.islandThresh) / (1 - cfg.islandThresh);
        const bottom = Math.round(cfg.islandBottomMin + rng.noise2(x, z, 17, seed + 22) * (cfg.islandBottomMax - cfg.islandBottomMin));
        const thick = Math.max(1, Math.round((cfg.islandThickMin + rng.noise2(x, z, 11, seed + 23) * (cfg.islandThickMax - cfg.islandThickMin)) * (0.35 + cover * 0.9)));
        const top = Math.min(sy - 2, bottom + thick);
        const edge = cover < 0.16;
        islandBottom[z * sx + x] = bottom;
        for (let y = bottom; y < top; y++) {
          let id = B.SKYSTONE;
          if (y === bottom) id = B.CLOUDSTONE;                              // bright undersides
          else if (edge) id = B.CLOUDSTONE;                                 // feathered rim
          else if (rng.noise2(x + y * 3, z, 9, seed + 24) > 0.66) id = B.CLOUDSTONE;
          if (y - bottom <= 5 && rng.hash3(x, y, z, seed + 26) > 0.972) id = B.BLOOM;
          setRaw(x, y, z, id);
        }
        // Shards live only in the lowest four layers, so every shard is within mining reach of a
        // player standing on the isle's underside.
        for (let y = bottom; y < Math.min(bottom + 4, sy); y++) {
          if (rng.hash3(x, y, z, seed + 27) > 0.984) shardCandidates.push([x, y, z]);
        }
      }
    }

    // --- seam spires: stepped basalt cones under an isle, a ten-jump climb past the seam ---
    const spires = [];
    const wanted = [
      [sx * 0.5 + 14, sz * 0.5 + 8],
      [sx * 0.5 - 18, sz * 0.5 + 12],
      [sx * 0.5 + 10, sz * 0.5 - 17],
      [sx * 0.5 - 13, sz * 0.5 - 15]
    ];
    for (let k = 0; k < cfg.spireCount; k++) {
      const jitter = rng.mulberry32(seed + 300 + k);
      const wx = Math.round(wanted[k][0]);
      const wz = Math.round(wanted[k][1]);
      // Slide the spire to the nearest column that has an isle overhead, so a flip has a landing.
      let cx = wx, cz = wz;
      // A whole isle must sit over the summit, not just one column, or the flip flies past it.
      const coveredAbove = (tx, tz) => {
        for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
          const ax = tx + dx, az = tz + dz;
          if (ax < 0 || az < 0 || ax >= sx || az >= sz) return false;
          if (!(islandBottom[az * sx + ax] > 0)) return false;
        }
        return true;
      };
      if (!coveredAbove(wx, wz)) {
        outer: for (let radius = 1; radius <= 30; radius += 1) {
          for (let a = 0; a < 16; a++) {
            const ang = (a / 16) * Math.PI * 2 + k;
            const tx = Math.round(wx + Math.cos(ang) * radius);
            const tz = Math.round(wz + Math.sin(ang) * radius);
            if (tx < 6 || tz < 6 || tx >= sx - 6 || tz >= sz - 6) continue;
            if (coveredAbove(tx, tz)) { cx = tx; cz = tz; break outer; }
          }
        }
      }
      const baseH = surface[Math.max(0, Math.min(sz - 1, cz)) * sx + Math.max(0, Math.min(sx - 1, cx))] || cfg.surfaceMin;
      const top = Math.round(cfg.spireTopMin + jitter() * (cfg.spireTopMax - cfg.spireTopMin));
      // A flat plaza around the foot of the tower, so the first step of the ramp is a step, not a wall.
      const plaza = Math.ceil(4.5);
      for (let dz = -plaza; dz <= plaza; dz++) {
        for (let dx = -plaza; dx <= plaza; dx++) {
          if (Math.sqrt(dx * dx + dz * dz) > 4.5) continue;
          for (let y = baseH + 1; y <= baseH + 7; y++) setRaw(cx + dx, y, cz + dz, B.AIR);
          if (getRaw(cx + dx, baseH, cz + dz) === B.AIR) setRaw(cx + dx, baseH, cz + dz, B.STONE);
        }
      }
      // The core: a tapering column of rock, wide enough to walk around.
      for (let y = baseH - 1; y <= top; y++) {
        const t = (y - baseH) / Math.max(1, top - baseH);
        const r = 2.3 - t * 0.5;
        const ri = Math.ceil(r);
        for (let dz = -ri; dz <= ri; dz++) {
          for (let dx = -ri; dx <= ri; dx++) {
            if (Math.sqrt(dx * dx + dz * dz) > r) continue;
            let id = y === top ? B.BASALT : B.STONE;
            if (rng.hash3(cx + dx, y, cz + dz, seed + 31) > 0.94) id = B.CINDER;
            else if (y % 7 === 0) id = B.BASALT;
            setRaw(cx + dx, y, cz + dz, id);
          }
        }
      }
      // The way up: a spiral of 2x2 steps, one block of rise per step, ~1.4 blocks apart, so a
      // single jump (1.25 blocks) always reaches the next one. Without this the tower is a wall.
      const steps = [];
      for (let i = 0; i < top - baseH; i++) {
        const angle = i * 0.5 + k * 1.7;
        const sxr = Math.round(Math.cos(angle) * 2.9);
        const szr = Math.round(Math.sin(angle) * 2.9);
        const y = baseH + 1 + i;
        for (let ox = 0; ox <= 1; ox++) for (let oz = 0; oz <= 1; oz++) {
          setRaw(cx + sxr + ox, y, cz + szr + oz, B.BASALT);
        }
        steps.push({ x: cx + sxr, y, z: cz + szr });
      }
      // A summit platform, so the walk over the seam is not a one-block balancing act.
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) setRaw(cx + dx, top, cz + dz, B.BASALT);
      spires.push({ x: cx, z: cz, top, base: baseH, steps });
    }

    // Guarantee a harvestable supply: ~30 shards, spread through the isles, all near an underside.
    let placedShards = 0;
    const stride = Math.max(1, Math.floor(shardCandidates.length / 30));
    for (let i = 0; i < shardCandidates.length && placedShards < 30; i += stride) {
      const [x, y, z] = shardCandidates[i];
      setRaw(x, y, z, B.SHARD);
      placedShards++;
    }

    // Spawn: on the turf near the world centre, one spire in sight.
    const spawnX = Math.floor(sx / 2) + 0.5;
    const spawnZ = Math.floor(sz / 2) + 0.5;
    // Stand on the warm ground, never on an isle: scan down from just under the seam.
    let spawnY = cfg.surfaceMin;
    for (let y = cfg.seamY - 3; y >= 0; y--) {
      if (B.isSolid(getRaw(Math.floor(spawnX), y, Math.floor(spawnZ)))) { spawnY = y + 1; break; }
    }

    const world = {
      seed, sizeX: sx, sizeY: sy, sizeZ: sz, data, spires, shardCount: placedShards,
      spawn: { x: spawnX, y: spawnY + 0.05, z: spawnZ },
      get: getRaw,
      set(x, y, z, id) {
        if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return false;
        data[at(x, y, z)] = id;
        if (SF.renderer && SF.renderer.markDirty) SF.renderer.markDirty(x, y, z);
        return true;
      },
      isSolid: (x, y, z) => B.isSolid(getRaw(x, y, z)),
      isOpaque: (x, y, z) => B.isOpaque(getRaw(x, y, z)),
      topAt(x, z) {
        for (let y = sy - 1; y >= 0; y--) if (B.isSolid(getRaw(x, y, z))) return y;
        return -1;
      },
      // The underside of the lowest isle above a column, or -1 when the sky is open there.
      isleBottomAt(x, z) {
        if (x < 0 || z < 0 || x >= sx || z >= sz) return -1;
        const b = islandBottom[z * sx + x];
        return b > 0 ? b : -1;
      },
      countShards() {
        let n = 0;
        for (let i = 0; i < data.length; i++) if (data[i] === B.SHARD) n++;
        return n;
      }
    };
    return world;
  }

  return { create };
})();

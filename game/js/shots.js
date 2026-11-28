// The four staged scenes the screenshots are taken from: each one poses the real game (same world,
// same renderer, same HUD) and is then photographed by tools/shoot.mjs. No mockups.
window.SF = window.SF || {};
SF.shots = (function () {
  const cfg = SF.config;
  const B = SF.blocks;

  // The isle column nearest (x, z) that has a shard within reach of its underside.
  function findShardIsle(world, nearX, nearZ) {
    let best = null;
    for (let y = 0; y < world.sizeY; y++) {
      for (let z = 1; z < world.sizeZ - 1; z++) {
        for (let x = 1; x < world.sizeX - 1; x++) {
          if (world.get(x, y, z) !== B.SHARD) continue;
          const bottom = world.isleBottomAt(x, z);
          if (bottom < 0) continue;
          const d = Math.hypot(x - nearX, z - nearZ) + (bottom - y) * 0.01;
          if (!best || d < best.d) best = { x, y, z, bottom, d };
        }
      }
    }
    return best;
  }

  // Stand on an isle underside, camera tipped up at the blocks overhead.
  function stageSkyfall(world, player) {
    const shard = findShardIsle(world, world.sizeX / 2, world.sizeZ / 2) || findShardIsle(world, 0, 0);
    if (!shard) return null;
    // Stand a little to the side of the shard so it sits in frame instead of under the crosshair.
    // Stand under the isle near its rim and look out over the edge: the ceiling of blocks above,
    // open sky and the warm ground a long way below. That is the frame that reads as inverted.
    const px = shard.x + 2.4;
    const pz = shard.z + 2.2;
    const bottom = world.isleBottomAt(Math.floor(px), Math.floor(pz)) || shard.bottom;
    let dirX = 0, dirZ = 0;
    for (let step = 1; step <= 22; step++) {
      for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
        const tx = px + ax * step, tz = pz + az * step;
        if (world.isleBottomAt(Math.floor(tx), Math.floor(tz)) < 0) { dirX = ax; dirZ = az; break; }
      }
      if (dirX || dirZ) break;
    }
    if (!dirX && !dirZ) { dirX = 1; dirZ = 0.4; }
    player.x = px;
    player.z = pz;
    player.y = bottom - cfg.playerHeight - 0.02;
    player.vy = 0;
    player.gravityUp = true;
    player.onGround = true;
    player.lives = cfg.maxLives;
    // Face the open edge, with the shard off to one side of the frame.
    player.yaw = Math.atan2(-dirX, -dirZ) + 0.5;
    player.pitch = -0.3;
    return shard;
  }

  function stageGround(world, player) {
    const s = world.spires[0];
    player.x = world.spawn.x;
    player.z = world.spawn.z;
    player.y = world.spawn.y;
    player.gravityUp = false;
    player.onGround = true;
    if (s) player.yaw = Math.atan2(-(s.x - player.x), -(s.z - player.z));
    player.pitch = 0.24;
  }

  function stageLose(world, player) {
    player.lives = cfg.maxLives - 1;
    player.x = world.spawn.x + 2;
    player.z = world.spawn.z + 3;
    player.y = cfg.voidBelow + 5;
    player.vy = -12;
    player.gravityUp = false;
    player.onGround = false;
    player.pitch = 0.62;
    player.yaw = 0.6;
  }

  function stage(name, ctx) {
    const { world, player } = ctx;
    switch (name) {
      case 'title':
        stageGround(world, player);
        player.pitch = 0.3;
        return 'title';
      case 'ground':
        stageGround(world, player);
        return 'playing';
      case 'skyfall':
        stageSkyfall(world, player);
        return 'playing';
      case 'lose':
        stageLose(world, player);
        return 'dead';
      default:
        stageGround(world, player);
        return 'playing';
    }
  }

  return { stage, stageGround, stageSkyfall, stageLose, findShardIsle };
})();

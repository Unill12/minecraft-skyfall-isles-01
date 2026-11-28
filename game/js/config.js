// Every tuning value of Skyfall Isles, in one place, with the target it was chosen for.
// Change them together: the seam altitude, spire height and island depth depend on each other.
window.SF = window.SF || {};
SF.config = {
  seed: 7,

  // ---- world shape ----
  sizeX: 96, sizeZ: 96, sizeY: 112,   // blocks; 96x96 keeps one neighbour's island in view
  chunk: 16,                          // 16^3 chunks: 252 total, all meshed once at load
  surfaceMin: 18, surfaceMax: 34,     // target: warm ground sits 6-26 blocks below the seam
  groundBase: 8,                      // the landmass floats: below this is open void
  edgeFalloff: 7,                     // blocks of cliff at the world edge, so the void is walkable-off
  seamY: 40,                          // gravity flips above this altitude (HUD "the seam")
  spireCount: 4,                      // stepped rock spires: a 10-14 jump climb to the seam
  spireTopMin: 43, spireTopMax: 47,   // target: a spire always carries the player past the seam

  // ---- inverted isles (the twist) ----
  islandScale: 26,                    // noise wavelength of the island cover
  islandThresh: 0.46,                 // target: just over half the sky has an isle overhead, so a flip lands
  islandBottomMin: 60, islandBottomMax: 68,  // undersides: 20-28 blocks above the seam
  islandThickMin: 7, islandThickMax: 17,
  shardChance: 0.055,                 // per isle cell in its lowest 5 layers -> ~34 shards in the world
  shardsToWin: 10,                    // target: two or three isles of mining at ~6 shards each

  // ---- player ----
  gravity: 26,                        // blocks/s^2; with jump speed 8.2 that clears 1.25 blocks
  jumpSpeed: 8.2,                     // target: 1-block steps are climbable, 2-block walls are not
  walkSpeed: 4.7, sprintSpeed: 7.4,
  playerRadius: 0.32, playerHeight: 1.72, eyeHeight: 1.56,
  maxLives: 3,                        // target: three clean mistakes, reachable in under a minute
  fallDamage: 0,                      // the void is the only way to lose, never a hard landing
  voidBelow: -12, voidAbove: 116,     // out of the isles on either side -> a life
  respawnDelay: 1.15,                 // seconds the death banner holds before you are set back
  mineReach: 5.5,
  breakSeconds: { 1: 0.5, 2: 0.6, 3: 1.15, 4: 1.6, 5: 1.9, 6: 2.6, 7: 0.9, 8: 0.65, 9: 1.5, 10: 1.3, 11: 2.0 },
  flight: false,                      // no flying: the twist is the only way up

  // ---- camera / look ----
  fov: 72, near: 0.06, far: 220,
  mouseSensitivity: 0.0021,
  pitchLimit: 1.54,

  // ---- scoring ----
  scorePerShard: 120, scorePerBlock: 1,
  fogStart: 48, fogEnd: 150,

  // ---- screenshots (see shots.json) ----
  shotWidth: 1280, shotHeight: 720
};

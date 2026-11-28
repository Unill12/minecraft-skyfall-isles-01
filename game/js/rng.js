// Seeded randomness only: no Math.random anywhere in the game, so a seed always builds one world.
window.SF = window.SF || {};
SF.rng = (function () {
  // 32-bit integer hash of a lattice point, seed included: returns [0, 1).
  function hash3(x, y, z, seed) {
    let h = seed | 0;
    h = Math.imul(h ^ (x | 0), 0x27d4eb2d);
    h ^= h >>> 15;
    h = Math.imul(h ^ (y | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h ^ (z | 0), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // Small sequential generator for decisions made while generating (ore pockets, isle cover).
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const smooth = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;

  // Value noise on a square lattice: smooth, cheap and deterministic.
  function noise2(x, z, scale, seed) {
    const fx = x / scale, fz = z / scale;
    const x0 = Math.floor(fx), z0 = Math.floor(fz);
    const tx = smooth(fx - x0), tz = smooth(fz - z0);
    const a = hash3(x0, 0, z0, seed);
    const b = hash3(x0 + 1, 0, z0, seed);
    const c = hash3(x0, 0, z0 + 1, seed);
    const d = hash3(x0 + 1, 0, z0 + 1, seed);
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  }

  // Two octaves: large landforms with a little roughness on top.
  function fbm2(x, z, scale, seed) {
    return noise2(x, z, scale, seed) * 0.7 + noise2(x, z, scale * 0.37, seed + 91) * 0.3;
  }

  // A rounded peak in [0,1] around (cx, cz), for spires and island centres.
  function bump(x, z, cx, cz, radius) {
    const dx = x - cx, dz = z - cz;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d >= radius) return 0;
    return Math.cos((d / radius) * Math.PI * 0.5);
  }

  return { hash3, mulberry32, noise2, fbm2, bump };
})();

// Block types and their hand-painted 16x16 textures. Every tile is drawn here in code with the
// seeded RNG: nothing is loaded from a file, and no two block types share a pattern.
window.SF = window.SF || {};
SF.blocks = (function () {
  const TILE = 16;
  const COLS = 4;
  const AIR = 0;
  const LOAM = 1, TURF = 2, STONE = 3, BASALT = 4, CINDER = 5, SKYSTONE = 6;
  const CLOUDSTONE = 7, BLOOM = 8, SHARD = 9, UMBRAL = 10;

  // tiles: [top, bottom, side]
  const T = {
    loam: 0, turfTop: 1, turfSide: 2, stone: 3, basalt: 4, cinder: 5,
    skystone: 6, cloudstone: 7, bloom: 8, shard: 9, umbral: 10
  };

  const defs = [];
  defs[AIR] = { id: AIR, name: 'air', opaque: false, solid: false };
  defs[LOAM] = { id: LOAM, name: 'loam', tiles: [T.loam, T.loam, T.loam], drop: LOAM, solid: true, opaque: true };
  defs[TURF] = { id: TURF, name: 'turf', tiles: [T.turfTop, T.loam, T.turfSide], drop: LOAM, solid: true, opaque: true };
  defs[STONE] = { id: STONE, name: 'stone', tiles: [T.stone, T.stone, T.stone], drop: STONE, solid: true, opaque: true };
  defs[BASALT] = { id: BASALT, name: 'basalt', tiles: [T.basalt, T.basalt, T.basalt], drop: BASALT, solid: true, opaque: true };
  defs[CINDER] = { id: CINDER, name: 'cinder ore', tiles: [T.cinder, T.cinder, T.cinder], drop: CINDER, solid: true, opaque: true, treasure: 4 };
  defs[SKYSTONE] = { id: SKYSTONE, name: 'skystone', tiles: [T.skystone, T.skystone, T.skystone], drop: SKYSTONE, solid: true, opaque: true };
  defs[CLOUDSTONE] = { id: CLOUDSTONE, name: 'cloudstone', tiles: [T.cloudstone, T.cloudstone, T.cloudstone], drop: CLOUDSTONE, solid: true, opaque: true };
  defs[BLOOM] = { id: BLOOM, name: 'glowbloom', tiles: [T.bloom, T.bloom, T.bloom], drop: null, solid: true, opaque: true, glow: true, treasure: 6 };
  defs[SHARD] = { id: SHARD, name: 'aurora shard', tiles: [T.shard, T.shard, T.shard], drop: null, solid: true, opaque: true, glow: true, shard: true };
  defs[UMBRAL] = { id: UMBRAL, name: 'umbral rock', tiles: [T.umbral, T.umbral, T.umbral], drop: UMBRAL, solid: true, opaque: true };

  const placeable = [LOAM, STONE, BASALT, UMBRAL, SKYSTONE, CLOUDSTONE];

  // ---- texture painting ----
  const palettes = [
    { base: [104, 74, 48], dark: [80, 55, 35], light: [128, 94, 62] },   // loam
    { base: [72, 118, 56], dark: [52, 92, 42], light: [110, 152, 78] },  // turf top
    { base: [100, 74, 46], dark: [74, 52, 32], light: [124, 92, 58] },   // turf side body
    { base: [124, 124, 134], dark: [96, 96, 106], light: [150, 150, 160] }, // stone
    { base: [74, 70, 92], dark: [52, 48, 68], light: [98, 92, 120] },    // basalt
    { base: [120, 120, 130], dark: [92, 92, 102], light: [146, 146, 156] }, // cinder host rock
    { base: [168, 160, 214], dark: [132, 122, 182], light: [228, 222, 255] }, // skystone
    { base: [238, 240, 255], dark: [206, 212, 240], light: [255, 255, 255] }, // cloudstone
    { base: [22, 62, 74], dark: [12, 40, 52], light: [88, 238, 220] },   // glowbloom shell
    { base: [64, 24, 92], dark: [36, 12, 58], light: [255, 104, 220] },  // shard shell
    { base: [38, 32, 54], dark: [24, 20, 36], light: [66, 56, 92] }      // umbral
  ];

  function paint(seed) {
    const size = TILE * COLS;
    const data = new Uint8Array(size * size * 4);
    const put = (x, y, c, a) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      const i = (y * size + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = a === undefined ? 255 : a;
    };
    const tileOrigin = (tile) => [(tile % COLS) * TILE, Math.floor(tile / COLS) * TILE];
    const blend = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

    // A grain pass: every tile starts with its own noise so no two tiles read alike.
    function grain(tile, p, rand) {
      const [ox, oy] = tileOrigin(tile);
      for (let y = 0; y < TILE; y++) {
        for (let x = 0; x < TILE; x++) {
          const n = rand();
          const c = n < 0.24 ? blend(p.base, p.dark, 0.55 + n) : n > 0.78 ? blend(p.base, p.light, 0.5) : p.base;
          put(ox + x, oy + y, c);
        }
      }
    }

    // 0 loam: pebbles and dark pits.
    {
      const rand = SF.rng.mulberry32(seed + 3);
      grain(T.loam, palettes[0], rand);
      const [ox, oy] = tileOrigin(T.loam);
      for (let i = 0; i < 13; i++) {
        const x = Math.floor(rand() * 14), y = Math.floor(rand() * 14);
        const c = rand() > 0.5 ? palettes[0].light : palettes[0].dark;
        put(ox + x, oy + y, c); put(ox + x + 1, oy + y, c); put(ox + x, oy + y + 1, blend(c, palettes[0].dark, 0.4));
      }
    }

    // 1 turf top: dense grass blades in two greens with warm flecks.
    {
      const rand = SF.rng.mulberry32(seed + 11);
      const [ox, oy] = tileOrigin(T.turfTop);
      grain(T.turfTop, palettes[1], rand);
      for (let i = 0; i < 40; i++) {
        const x = Math.floor(rand() * 16), y = Math.floor(rand() * 16);
        const c = rand() > 0.35 ? palettes[1].light : palettes[1].dark;
        put(ox + x, oy + y, c);
        if (rand() > 0.6) put(ox + x, oy + y + 1, blend(c, palettes[1].dark, 0.35));
      }
      for (let i = 0; i < 5; i++) put(ox + Math.floor(rand() * 16), oy + Math.floor(rand() * 16), [150, 140, 80]);
    }

    // 2 turf side: grass over the lip of loam, ragged edge.
    {
      const rand = SF.rng.mulberry32(seed + 17);
      grain(T.turfSide, palettes[2], rand);
      const [ox, oy] = tileOrigin(T.turfSide);
      for (let x = 0; x < 16; x++) {
        const lip = 3 + (rand() > 0.55 ? 1 : 0) + (rand() > 0.85 ? 1 : 0);
        for (let y = 0; y < lip; y++) {
          put(ox + x, oy + y, y === 0 ? palettes[1].light : palettes[1].base);
        }
        put(ox + x, oy + lip, blend(palettes[1].dark, palettes[2].base, 0.5));
      }
      for (let i = 0; i < 8; i++) put(ox + Math.floor(rand() * 16), oy + 6 + Math.floor(rand() * 9), palettes[2].dark);
    }

    // 3 stone: blotches and a hairline crack.
    {
      const rand = SF.rng.mulberry32(seed + 23);
      grain(T.stone, palettes[3], rand);
      const [ox, oy] = tileOrigin(T.stone);
      for (let i = 0; i < 10; i++) {
        const x = Math.floor(rand() * 13), y = Math.floor(rand() * 13);
        const c = rand() > 0.5 ? palettes[3].light : palettes[3].dark;
        put(ox + x, oy + y, c); put(ox + x + 1, oy + y, c); put(ox + x + 2, oy + y, blend(c, palettes[3].base, 0.5));
        put(ox + x, oy + y + 1, blend(c, palettes[3].dark, 0.4));
      }
      let cx = 2, cy = 12;
      for (let i = 0; i < 9; i++) {
        put(ox + cx, oy + cy, palettes[3].dark);
        cx += rand() > 0.5 ? 1 : 0; cy -= 1;
      }
    }

    // 4 basalt: vertical columns of dark rock with bright column edges.
    {
      const rand = SF.rng.mulberry32(seed + 31);
      grain(T.basalt, palettes[4], rand);
      const [ox, oy] = tileOrigin(T.basalt);
      for (const x of [1, 5, 10, 14]) {
        for (let y = 0; y < 16; y++) if (rand() > 0.12) put(ox + x, oy + y, palettes[4].dark);
        for (let y = 0; y < 16; y++) if (rand() > 0.7) put(ox + x + 1, oy + y, palettes[4].light);
      }
      for (let i = 0; i < 7; i++) put(ox + Math.floor(rand() * 16), oy + Math.floor(rand() * 16), palettes[4].light);
    }

    // 5 cinder ore: grey host rock with warm nuggets ringed dark.
    {
      const rand = SF.rng.mulberry32(seed + 37);
      grain(T.cinder, palettes[5], rand);
      const [ox, oy] = tileOrigin(T.cinder);
      const hot = [255, 138, 58], hotLight = [255, 208, 128], rim = [70, 44, 34];
      for (let n = 0; n < 5; n++) {
        const x = 1 + Math.floor(rand() * 12), y = 1 + Math.floor(rand() * 12);
        for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) put(ox + x + dx, oy + y + dy, rim);
        put(ox + x, oy + y, hot); put(ox + x + 1, oy + y, hot);
        put(ox + x, oy + y + 1, hot); put(ox + x + 1, oy + y + 1, hotLight);
      }
    }

    // 6 skystone: pale violet rock crossed by diagonal veins.
    {
      const rand = SF.rng.mulberry32(seed + 41);
      grain(T.skystone, palettes[6], rand);
      const [ox, oy] = tileOrigin(T.skystone);
      for (let i = 0; i < 16; i++) {
        put(ox + i, oy + ((i * 3 + 5) % 16), palettes[6].light);
        put(ox + i, oy + ((i * 3 + 6) % 16), blend(palettes[6].light, palettes[6].base, 0.5));
      }
      for (let i = 0; i < 16; i++) put(ox + ((i * 5 + 2) % 16), oy + i, palettes[6].dark);
      for (let i = 0; i < 6; i++) put(ox + Math.floor(rand() * 16), oy + Math.floor(rand() * 16), [252, 250, 255]);
    }

    // 7 cloudstone: white billows with soft grey hollows.
    {
      const rand = SF.rng.mulberry32(seed + 43);
      const [ox, oy] = tileOrigin(T.cloudstone);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const wave = Math.sin((x / 16) * Math.PI * 2 + y * 0.7) * 0.5 + 0.5;
        put(ox + x, oy + y, blend(palettes[7].base, palettes[7].dark, wave * 0.55));
      }
      for (let i = 0; i < 4; i++) {
        const cx = Math.floor(rand() * 12), cy = Math.floor(rand() * 12);
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 4; dx++) {
          const inPuff = (dx === 0 || dx === 3) && (dy === 0 || dy === 2) ? false : true;
          if (inPuff) put(ox + cx + dx, oy + cy + dy, palettes[7].light);
        }
      }
    }

    // 8 glowbloom: a cyan crystal lattice in dark shell rock, glowing on its own.
    {
      const rand = SF.rng.mulberry32(seed + 47);
      grain(T.bloom, palettes[8], rand);
      const [ox, oy] = tileOrigin(T.bloom);
      for (let i = 0; i < 16; i++) {
        put(ox + i, oy + i, palettes[8].light);
        put(ox + 15 - i, oy + i, palettes[8].light);
      }
      for (let i = 2; i < 14; i += 3) {
        put(ox + i, oy + 7, palettes[8].light);
        put(ox + i, oy + 8, palettes[8].light);
      }
      for (let i = 0; i < 6; i++) put(ox + Math.floor(rand() * 16), oy + Math.floor(rand() * 16), [190, 255, 252]);
    }

    // 9 aurora shard: a magenta gem with a bright white core, unmistakable in a wall.
    {
      const rand = SF.rng.mulberry32(seed + 53);
      grain(T.shard, palettes[9], rand);
      const [ox, oy] = tileOrigin(T.shard);
      for (let y = 0; y < 16; y++) {
        const half = Math.max(0, 7 - Math.abs(y - 7));
        for (let x = 8 - half; x <= 7 + half; x++) {
          const edge = (x === 8 - half || x === 7 + half) ? true : false;
          put(ox + x, oy + y, edge ? [150, 40, 130] : palettes[9].light);
        }
      }
      for (let y = 5; y < 11; y++) for (let x = 6; x < 10; x++) if ((x + y) % 3 !== 0) put(ox + x, oy + y, [255, 236, 255]);
      for (let i = 0; i < 4; i++) put(ox + Math.floor(rand() * 4), oy + Math.floor(rand() * 16), [255, 150, 235]);
    }

    // 10 umbral rock: near-black stone with violet flecks, the deep floor of the world.
    {
      const rand = SF.rng.mulberry32(seed + 59);
      grain(T.umbral, palettes[10], rand);
      const [ox, oy] = tileOrigin(T.umbral);
      for (let i = 0; i < 12; i++) {
        const x = Math.floor(rand() * 15), y = Math.floor(rand() * 15);
        put(ox + x, oy + y, palettes[10].light);
        if (rand() > 0.5) put(ox + x + 1, oy + y, blend(palettes[10].light, palettes[10].dark, 0.5));
      }
    }

    return { width: size, height: size, data };
  }

  // UV rectangle of a tile inside the atlas, inset by half a texel so NEAREST never bleeds.
  function tileUV(tile, out) {
    const size = TILE * COLS;
    const cx = tile % COLS, cy = Math.floor(tile / COLS);
    const u0 = (cx * TILE + 0.5) / size;
    const u1 = ((cx + 1) * TILE - 0.5) / size;
    const v0 = (cy * TILE + 0.5) / size;
    const v1 = ((cy + 1) * TILE - 0.5) / size;
    out[0] = u0; out[1] = v1; out[2] = u1; out[3] = v1; out[4] = u1; out[5] = v0; out[6] = u0; out[7] = v0;
    return out;
  }

  // A 32px icon of a block's top face, for the hotbar: drawn from the same atlas pixels.
  function iconDataURL(atlas, id) {
    const def = defs[id];
    const tile = def.tiles[0];
    const size = TILE * COLS;
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(32, 32);
    const ox = (tile % COLS) * TILE, oy = Math.floor(tile / COLS) * TILE;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const sx = ox + Math.floor(x / 2), sy = oy + Math.floor(y / 2);
      const si = (sy * size + sx) * 4;
      const di = (y * 32 + x) * 4;
      img.data[di] = atlas.data[si];
      img.data[di + 1] = atlas.data[si + 1];
      img.data[di + 2] = atlas.data[si + 2];
      img.data[di + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  }

  const breakSeconds = SF.config.breakSeconds;

  return {
    AIR, LOAM, TURF, STONE, BASALT, CINDER, SKYSTONE, CLOUDSTONE, BLOOM, SHARD, UMBRAL,
    TILE, COLS, defs, placeable, tileUV, paint, iconDataURL,
    name: (id) => (defs[id] ? defs[id].name : 'air'),
    isSolid: (id) => id !== AIR && defs[id] !== undefined && defs[id].solid,
    isOpaque: (id) => id !== AIR && defs[id] !== undefined && defs[id].opaque,
    breakTime: (id) => breakSeconds[id] || 1,
    drop: (id) => (defs[id] ? defs[id].drop : null),
    isShard: (id) => !!(defs[id] && defs[id].shard),
    isGlow: (id) => !!(defs[id] && defs[id].glow),
    treasure: (id) => (defs[id] && defs[id].treasure) || 0
  };
})();

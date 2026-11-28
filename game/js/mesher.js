// Chunk meshing: one interleaved buffer per 16^3 chunk, interior faces dropped, ambient occlusion
// baked into the vertex shade. No per-frame CPU work for geometry.
window.SF = window.SF || {};
SF.mesher = (function () {
  const B = SF.blocks;

  // Face definitions: unit-cube corners, then the two tangent axes used for AO.
  const rawFaces = [
    { n: [1, 0, 0], corners: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]], light: 0.78 },
    { n: [-1, 0, 0], corners: [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]], light: 0.78 },
    { n: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], light: 1.0 },
    { n: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], light: 0.56 },
    { n: [0, 0, 1], corners: [[1, 0, 1], [0, 0, 1], [0, 1, 1], [1, 1, 1]], light: 0.88 },
    { n: [0, 0, -1], corners: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], light: 0.88 }
  ];

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // Make every quad counter-clockwise seen from outside the block, and give each corner its
  // ambient-occlusion sample offsets.
  const faces = rawFaces.map((f) => {
    let corners = f.corners.map((c) => c.slice());
    const normal = cross(
      [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1], corners[1][2] - corners[0][2]],
      [corners[2][0] - corners[1][0], corners[2][1] - corners[1][1], corners[2][2] - corners[1][2]]
    );
    if (dot(normal, f.n) < 0) corners = corners.slice().reverse();
    // Tangents: pick the two axes the face spans.
    const axis = f.n[0] !== 0 ? 0 : f.n[1] !== 0 ? 1 : 2;
    const tangents = [0, 1, 2].filter((a) => a !== axis);
    const ao = corners.map((c) => {
      const s = [0, 0, 0];
      s[tangents[0]] = c[tangents[0]] > 0.5 ? 1 : -1;
      s[tangents[1]] = c[tangents[1]] > 0.5 ? 1 : -1;
      const a = [0, 0, 0]; a[tangents[0]] = s[tangents[0]];
      const b = [0, 0, 0]; b[tangents[1]] = s[tangents[1]];
      const combo = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
      return { a, b, combo };
    });
    return { n: f.n, corners, light: f.light, ao };
  });

  const AO_SHADE = [0.55, 0.7, 0.86, 1.0];
  const uvScratch = new Float32Array(8);

  function build(world, cx, cy, cz) {
    const C = SF.config.chunk;
    const ox = cx * C, oy = cy * C, oz = cz * C;
    const positions = [];
    const pushTri = (block, face, tileUv) => {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const corner = face.corners[i];
        const ao = face.ao[i];
        const occ = ao;
        const s1 = world.isOpaque(block.x + face.n[0] + occ.a[0], block.y + face.n[1] + occ.a[1], block.z + face.n[2] + occ.a[2]) ? 1 : 0;
        const s2 = world.isOpaque(block.x + face.n[0] + occ.b[0], block.y + face.n[1] + occ.b[1], block.z + face.n[2] + occ.b[2]) ? 1 : 0;
        const cc = world.isOpaque(block.x + face.n[0] + occ.combo[0], block.y + face.n[1] + occ.combo[1], block.z + face.n[2] + occ.combo[2]) ? 1 : 0;
        const level = s1 && s2 ? 0 : 3 - (s1 + s2 + cc);
        let shade = face.light * AO_SHADE[level];
        if (block.glow) shade = Math.min(1.45, shade * 1.42);
        positions.push(
          block.x + corner[0], block.y + corner[1], block.z + corner[2],
          tileUv[i * 2], tileUv[i * 2 + 1],
          shade
        );
      }
    };

    for (let ly = 0; ly < C; ly++) {
      const y = oy + ly;
      if (y >= world.sizeY) break;
      for (let lz = 0; lz < C; lz++) {
        const z = oz + lz;
        if (z >= world.sizeZ) break;
        for (let lx = 0; lx < C; lx++) {
          const x = ox + lx;
          if (x >= world.sizeX) break;
          const id = world.get(x, y, z);
          if (id === B.AIR) continue;
          const def = B.defs[id];
          const glow = !!def.glow;
          const block = { x, y, z, glow };
          for (let f = 0; f < 6; f++) {
            const face = faces[f];
            const nx = x + face.n[0], ny = y + face.n[1], nz = z + face.n[2];
            if (world.isOpaque(nx, ny, nz)) continue;
            const tile = f === 2 ? def.tiles[0] : f === 3 ? def.tiles[1] : def.tiles[2];
            B.tileUV(tile, uvScratch);
            pushTri(block, face, uvScratch);
          }
        }
      }
    }
    return new Float32Array(positions);
  }

  return { build, faces };
})();

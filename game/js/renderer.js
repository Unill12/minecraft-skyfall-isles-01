// The renderer: WebGL2, one texture atlas, one buffer per chunk, a gradient sky and distance fog.
// Nothing per-frame is uploaded unless a block changed; the frame cost is one draw call per chunk in range.
window.SF = window.SF || {};
SF.renderer = (function () {
  const cfg = SF.config;
  const B = SF.blocks;

  const mat4 = {
    identity() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
    multiply(a, b, out) {
      const o = out || new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
      }
      return o;
    },
    perspective(fovy, aspect, near, far, out) {
      const o = out || new Float32Array(16);
      const f = 1 / Math.tan(fovy / 2);
      o.fill(0);
      o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1;
      o[14] = (2 * far * near) / (near - far);
      return o;
    },
    lookAt(eye, target, up, out) {
      const o = out || new Float32Array(16);
      let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
      let len = Math.hypot(zx, zy, zz) || 1;
      zx /= len; zy /= len; zz /= len;
      let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
      len = Math.hypot(xx, xy, xz) || 1;
      xx /= len; xy /= len; xz /= len;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
      o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
      o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
      o[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
      o[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
      o[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
      o[15] = 1;
      return o;
    }
  };

  const WORLD_VS = `#version 300 es
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec2 aUV;
  layout(location=2) in float aShade;
  uniform mat4 uVP;
  uniform vec3 uCam;
  out vec2 vUV; out float vShade; out float vDist;
  void main() {
    gl_Position = uVP * vec4(aPos, 1.0);
    vUV = aUV; vShade = aShade; vDist = distance(aPos, uCam);
  }`;

  const WORLD_FS = `#version 300 es
  precision mediump float;
  uniform sampler2D uTex;
  uniform vec3 uFog;
  uniform float uFogStart, uFogEnd;
  in vec2 vUV; in float vShade; in float vDist;
  out vec4 outColor;
  void main() {
    vec4 texel = texture(uTex, vUV);
    vec3 lit = texel.rgb * vShade;
    float f = clamp((vDist - uFogStart) / (uFogEnd - uFogStart), 0.0, 1.0);
    outColor = vec4(mix(lit, uFog, f * 0.88), 1.0);
  }`;

  const SKY_VS = `#version 300 es
  layout(location=0) in vec2 aCorner;
  uniform vec3 uForward, uRight, uUp;
  uniform float uTanHalf, uAspect;
  out vec3 vRay;
  void main() {
    gl_Position = vec4(aCorner, 0.9999, 1.0);
    vRay = normalize(uForward + uRight * (aCorner.x * uTanHalf * uAspect) + uUp * (aCorner.y * uTanHalf));
  }`;

  const SKY_FS = `#version 300 es
  precision mediump float;
  uniform vec3 uTop, uHorizon, uUnder;
  in vec3 vRay;
  out vec4 outColor;
  void main() {
    float y = vRay.y;
    vec3 c;
    if (y >= 0.0) {
      c = mix(uHorizon, uTop, pow(clamp(y, 0.0, 1.0), 0.65));
    } else {
      c = mix(uHorizon, uUnder, pow(clamp(-y, 0.0, 1.0), 0.5));
    }
    outColor = vec4(c, 1.0);
  }`;

  const state = {
    gl: null, canvas: null, world: null, chunks: new Map(), dirty: new Set(),
    worldProgram: null, skyProgram: null, atlasTex: null, skyVao: null,
    stats: { drawCalls: 0, triangles: 0, chunks: 0, built: 0 }
  };

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error('shader: ' + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    return p;
  }

  function init(canvas) {
    state.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Skyfall Isles needs WebGL2');
    state.gl = gl;
    state.worldProgram = program(gl, WORLD_VS, WORLD_FS);
    state.skyProgram = program(gl, SKY_VS, SKY_FS);

    const atlas = B.paint(cfg.seed);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, atlas.width, atlas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas.data);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
    state.atlasTex = tex;
    state.atlas = atlas;

    const skyVao = gl.createVertexArray();
    gl.bindVertexArray(skyVao);
    const skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    state.skyVao = skyVao;
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clearColor(0.05, 0.04, 0.1, 1);
    resize();
    return state;
  }

  function resize() {
    const gl = state.gl, canvas = state.canvas;
    if (!gl || !canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(320, Math.floor((canvas.clientWidth || window.innerWidth) * dpr));
    const h = Math.max(200, Math.floor((canvas.clientHeight || window.innerHeight) * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  const key = (cx, cy, cz) => cx + ',' + cy + ',' + cz;

  function uploadChunk(cx, cy, cz) {
    const gl = state.gl;
    const k = key(cx, cy, cz);
    const existing = state.chunks.get(k);
    const verts = SF.mesher.build(state.world, cx, cy, cz);
    const count = verts.length / 6;
    if (existing) {
      if (count === 0) {
        gl.deleteBuffer(existing.buffer);
        gl.deleteVertexArray(existing.vao);
        state.chunks.delete(k);
        return;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, existing.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      existing.count = count;
      return;
    }
    if (count === 0) return;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const stride = 6 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 20);
    gl.bindVertexArray(null);
    state.chunks.set(k, { vao, buffer, count, cx, cy, cz });
  }

  // Mesh every chunk once. Chunks with no faces keep no buffer, so the draw list is only what shows.
  function buildWorld(world, onProgress) {
    state.world = world;
    state.chunks.clear();
    const C = cfg.chunk;
    const nx = Math.ceil(world.sizeX / C), ny = Math.ceil(world.sizeY / C), nz = Math.ceil(world.sizeZ / C);
    let built = 0;
    for (let cy = 0; cy < ny; cy++) {
      for (let cz = 0; cz < nz; cz++) {
        for (let cx = 0; cx < nx; cx++) {
          uploadChunk(cx, cy, cz);
          built++;
          if (onProgress) onProgress(built, nx * ny * nz);
        }
      }
    }
    state.stats.built = built;
    return built;
  }

  function markDirty(x, y, z) {
    // A face on a chunk border reads its neighbour, so the neighbour is rebuilt too: at most 7 chunks.
    state.dirty.add(key(Math.floor(x / cfg.chunk), Math.floor(y / cfg.chunk), Math.floor(z / cfg.chunk)));
    const probes = [[x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]];
    for (const [px, py, pz] of probes) {
      if (px < 0 || py < 0 || pz < 0) continue;
      state.dirty.add(key(Math.floor(px / cfg.chunk), Math.floor(py / cfg.chunk), Math.floor(pz / cfg.chunk)));
    }
  }

  function flushDirty() {
    if (state.dirty.size === 0) return;
    for (const k of state.dirty) {
      const [cx, cy, cz] = k.split(',').map(Number);
      uploadChunk(cx, cy, cz);
    }
    state.dirty.clear();
  }

  const skyTop = [0.09, 0.07, 0.22];
  const skyHorizon = [0.63, 0.68, 0.86];
  const skyUnder = [0.03, 0.02, 0.07];
  const fog = [0.55, 0.6, 0.8];

  function render(camera) {
    const gl = state.gl;
    if (!gl) return;
    resize();
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = state.canvas.width / state.canvas.height;
    const proj = mat4.perspective((cfg.fov * Math.PI) / 180, aspect, cfg.near, cfg.far);
    const cy = Math.cos(camera.pitch), sy = Math.sin(camera.pitch);
    const forward = [-Math.sin(camera.yaw) * cy, sy, -Math.cos(camera.yaw) * cy];
    const right = [Math.cos(camera.yaw), 0, -Math.sin(camera.yaw)];
    const up = [
      right[1] * forward[2] - right[2] * forward[1],
      right[2] * forward[0] - right[0] * forward[2],
      right[0] * forward[1] - right[1] * forward[0]
    ];
    const eye = camera.eye;
    const target = [eye[0] + forward[0], eye[1] + forward[1], eye[2] + forward[2]];
    const view = mat4.lookAt(eye, target, [0, 1, 0]);
    const vp = mat4.multiply(proj, view);

    // Sky first, with the depth test off so the world always draws over it.
    gl.depthMask(false);
    gl.useProgram(state.skyProgram);
    gl.uniform3fv(gl.getUniformLocation(state.skyProgram, 'uForward'), forward);
    gl.uniform3fv(gl.getUniformLocation(state.skyProgram, 'uRight'), right);
    gl.uniform3fv(gl.getUniformLocation(state.skyProgram, 'uUp'), up);
    gl.uniform1f(gl.getUniformLocation(state.skyProgram, 'uTanHalf'), Math.tan((cfg.fov * Math.PI) / 360));
    gl.uniform1f(gl.getUniformLocation(state.skyProgram, 'uAspect'), aspect);
    gl.uniform3fv(gl.getUniformLocation(state.skyProgram, 'uTop'), skyTop);
    gl.uniform3fv(gl.getUniformLocation(state.skyProgram, 'uHorizon'), skyHorizon);
    gl.uniform3fv(gl.getUniformLocation(state.skyProgram, 'uUnder'), skyUnder);
    gl.bindVertexArray(state.skyVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);

    gl.useProgram(state.worldProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state.atlasTex);
    gl.uniform1i(gl.getUniformLocation(state.worldProgram, 'uTex'), 0);
    gl.uniformMatrix4fv(gl.getUniformLocation(state.worldProgram, 'uVP'), false, vp);
    gl.uniform3fv(gl.getUniformLocation(state.worldProgram, 'uCam'), eye);
    gl.uniform3fv(gl.getUniformLocation(state.worldProgram, 'uFog'), fog);
    gl.uniform1f(gl.getUniformLocation(state.worldProgram, 'uFogStart'), cfg.fogStart);
    gl.uniform1f(gl.getUniformLocation(state.worldProgram, 'uFogEnd'), cfg.fogEnd);

    const C = cfg.chunk;
    const range = cfg.fogEnd + 24;
    let calls = 0, tris = 0, chunks = 0;
    for (const chunk of state.chunks.values()) {
      const cxw = chunk.cx * C + C / 2, cyw = chunk.cy * C + C / 2, czw = chunk.cz * C + C / 2;
      const dx = cxw - eye[0], dy = cyw - eye[1], dz = czw - eye[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist > range) continue;
      // Cheap frustum test: drop whole chunks behind the camera before touching state changes.
      if (dx * forward[0] + dy * forward[1] + dz * forward[2] < -C * 1.5) continue;
      gl.bindVertexArray(chunk.vao);
      gl.drawArrays(gl.TRIANGLES, 0, chunk.count);
      calls++;
      tris += chunk.count / 3;
      chunks++;
    }
    gl.bindVertexArray(null);
    state.stats.drawCalls = calls;
    state.stats.triangles = tris;
    state.stats.chunks = chunks;
  }

  return {
    init, resize, render, buildWorld, markDirty, flushDirty, mat4,
    state,
    get gl() { return state.gl; },
    get stats() { return state.stats; },
    get atlas() { return state.atlas; }
  };
})();

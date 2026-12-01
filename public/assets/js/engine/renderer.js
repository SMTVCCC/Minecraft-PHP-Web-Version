import { mat4, clamp } from '../core/util.js';

const TERRAIN_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in float aLight;
uniform mat4 uProj;
uniform mat4 uView;
out vec2 vUV;
out float vLight;
out float vDist;
void main() {
  vec4 viewPos = uView * vec4(aPos, 1.0);
  gl_Position = uProj * viewPos;
  vUV = aUV;
  vLight = aLight;
  vDist = length(viewPos.xyz);
}`;

const TERRAIN_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
in float vLight;
in float vDist;
uniform sampler2D uTex;
uniform float uDaylight;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
out vec4 outColor;
void main() {
  vec4 tex = texture(uTex, vUV);
  if (tex.a < 0.05) discard;
  vec3 col = tex.rgb * vLight * mix(0.30, 1.0, uDaylight);
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  col = mix(col, uFogColor, fog * 0.82);
  outColor = vec4(col, tex.a);
}`;

const SKY_VS = `#version 300 es
layout(location=0) in vec2 aPos;
uniform mat4 uInvVP;
out vec3 vRay;
void main() {
  vec4 p = uInvVP * vec4(aPos, 1.0, 1.0);
  vRay = p.xyz / p.w;
  gl_Position = vec4(aPos, 0.99999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec3 vRay;
uniform vec3 uSunDir;
uniform float uDaylight;
uniform float uTime;
uniform float uClouds;
out vec4 outColor;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
void main() {
  vec3 dir = normalize(vRay);
  float h = clamp(dir.y, 0.0, 1.0);
  vec3 dayZenith = vec3(0.30, 0.53, 0.92);
  vec3 dayHorizon = vec3(0.72, 0.85, 0.98);
  vec3 nightZenith = vec3(0.015, 0.02, 0.055);
  vec3 nightHorizon = vec3(0.05, 0.07, 0.14);
  vec3 zenith = mix(nightZenith, dayZenith, uDaylight);
  vec3 horizon = mix(nightHorizon, dayHorizon, uDaylight);
  vec3 col = mix(horizon, zenith, pow(h, 0.55));
  float sun = max(dot(dir, normalize(uSunDir)), 0.0);
  vec3 sunColor = mix(vec3(1.0, 0.5, 0.2), vec3(1.0, 0.95, 0.75), clamp(uSunDir.y * 2.0 + 0.5, 0.0, 1.0));
  col += sunColor * pow(sun, 380.0) * 0.9;
  col += sunColor * pow(sun, 12.0) * 0.18 * uDaylight;
  if (uDaylight < 0.45 && dir.y > 0.0) {
    vec2 cell = floor(dir.xz * 240.0);
    float star = step(0.9965, hash(cell));
    col += vec3(star) * (1.0 - uDaylight / 0.45) * 0.8;
  }
  if (uClouds > 0.5 && dir.y > 0.04) {
    float c = sin(dir.x * 9.0 + uTime * 0.015) * sin(dir.z * 7.0 - uTime * 0.012);
    c += sin(dir.x * 21.0 - uTime * 0.02) * 0.35;
    if (c > 0.45) col = mix(col, vec3(0.95, 0.97, 1.0), 0.18 * uDaylight + 0.04);
  }
  col = mix(col, horizon, smoothstep(0.02, -0.12, dir.y) * 0.6);
  outColor = vec4(col, 1.0);
}`;

const COLOR_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aColor;
uniform mat4 uProj;
uniform mat4 uView;
out vec3 vColor;
void main() {
  gl_Position = uProj * uView * vec4(aPos, 1.0);
  vColor = aColor;
}`;

const COLOR_FS = `#version 300 es
precision mediump float;
in vec3 vColor;
uniform float uAlpha;
out vec4 outColor;
void main() {
  outColor = vec4(vColor, uAlpha);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('着色器编译失败: ' + log);
  }
  return shader;
}

function program(gl, vsSource, fsSource) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSource));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSource));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('着色器链接失败: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

export class Renderer {
  constructor(canvas, atlas, settings) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;
    this.settings = settings;
    this.chunkMeshes = new Map();
    this.visibleChunks = 0;
    this.drawCalls = 0;
    this.triangles = 0;
    this.time = 0;
    this.programTerrain = program(gl, TERRAIN_VS, TERRAIN_FS);
    this.programSky = program(gl, SKY_VS, SKY_FS);
    this.programColor = program(gl, COLOR_VS, COLOR_FS);
    this.terrainUniforms = this.uniforms(this.programTerrain, ['uProj', 'uView', 'uTex', 'uDaylight', 'uFogColor', 'uFogNear', 'uFogFar']);
    this.skyUniforms = this.uniforms(this.programSky, ['uInvVP', 'uSunDir', 'uDaylight', 'uTime', 'uClouds']);
    this.colorUniforms = this.uniforms(this.programColor, ['uProj', 'uView', 'uAlpha']);
    this.skyVao = gl.createVertexArray();
    gl.bindVertexArray(this.skyVao);
    const skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.colorVao = gl.createVertexArray();
    this.colorPos = gl.createBuffer();
    this.colorCol = gl.createBuffer();
    gl.bindVertexArray(this.colorVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorPos);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorCol);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.atlasTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    this.resize();
  }

  uniforms(program, names) {
    const out = {};
    for (const name of names) out[name] = this.gl.getUniformLocation(program, name);
    return out;
  }

  setSettings(settings) {
    this.settings = settings;
    this.resize();
  }

  setAtlas(atlas) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  resize() {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = this.settings?.resScale || 1;
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr * scale));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr * scale));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
  }

  uploadChunk(chunk, mesh) {
    const gl = this.gl;
    const old = this.chunkMeshes.get(chunk.key);
    if (old) this.disposeMesh(old);
    const entry = { opaque: null, cutout: null, transparent: null, key: chunk.key };
    for (const pass of ['opaque', 'cutout', 'transparent']) {
      const data = mesh[pass];
      if (!data || !data.count) continue;
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const posBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data.positions, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      const uvBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data.uvs, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
      const lightBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, lightBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data.lights, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
      const indexBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      entry[pass] = { vao, posBuf, uvBuf, lightBuf, indexBuf, count: data.indices.length };
    }
    this.chunkMeshes.set(chunk.key, entry);
    chunk.meshBuilt = true;
    chunk.meshDirty = false;
  }

  disposeMesh(entry) {
    const gl = this.gl;
    for (const pass of ['opaque', 'cutout', 'transparent']) {
      const data = entry[pass];
      if (!data) continue;
      gl.deleteVertexArray(data.vao);
      gl.deleteBuffer(data.posBuf);
      gl.deleteBuffer(data.uvBuf);
      gl.deleteBuffer(data.lightBuf);
      gl.deleteBuffer(data.indexBuf);
    }
  }

  removeChunk(key) {
    const entry = this.chunkMeshes.get(key);
    if (entry) {
      this.disposeMesh(entry);
      this.chunkMeshes.delete(key);
    }
  }

  render(data) {
    const gl = this.gl;
    const { world, player, entities = [], remotePlayers = [], particles = [], target = null, dayTime = 0.35, dt = 0 } = data;
    this.time += dt;
    this.resize();
    gl.clearColor(0.55, 0.7, 0.9, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const proj = mat4.perspective((this.settings?.fov || 75) * Math.PI / 180, aspect, 0.08, 900);
    const camera = mat4.multiply(
      mat4.translate(player.eye[0], player.eye[1], player.eye[2]),
      mat4.multiply(mat4.rotateY(player.yaw), mat4.rotateX(player.pitch)),
    );
    const view = mat4.invert(camera);
    const invVP = mat4.invert(mat4.multiply(proj, view));

    const angle = (dayTime - 0.25) * Math.PI * 2;
    const sun = [Math.cos(angle) * 0.7, Math.sin(angle), 0.35];
    const sunLen = Math.hypot(...sun) || 1;
    const sunDir = sun.map((v) => v / sunLen);
    const daylight = clamp(sunDir[1] * 1.8 + 0.42, 0.16, 1);
    const fogDay = [0.62, 0.76, 0.94];
    const fogNight = [0.03, 0.045, 0.09];
    const fogColor = fogDay.map((v, i) => fogNight[i] + (v - fogNight[i]) * daylight);

    // 天空
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.programSky);
    gl.uniformMatrix4fv(this.skyUniforms.uInvVP, false, invVP);
    gl.uniform3fv(this.skyUniforms.uSunDir, new Float32Array(sunDir));
    gl.uniform1f(this.skyUniforms.uDaylight, daylight);
    gl.uniform1f(this.skyUniforms.uTime, this.time);
    gl.uniform1f(this.skyUniforms.uClouds, this.settings?.clouds ? 1 : 0);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.disable(gl.BLEND);
    gl.useProgram(this.programTerrain);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.uniform1i(this.terrainUniforms.uTex, 0);
    gl.uniformMatrix4fv(this.terrainUniforms.uProj, false, proj);
    gl.uniformMatrix4fv(this.terrainUniforms.uView, false, view);
    gl.uniform1f(this.terrainUniforms.uDaylight, daylight);
    gl.uniform3fv(this.terrainUniforms.uFogColor, new Float32Array(fogColor));
    gl.uniform1f(this.terrainUniforms.uFogNear, (this.settings?.renderDistance || 6) * 16 * 0.55);
    gl.uniform1f(this.terrainUniforms.uFogFar, (this.settings?.renderDistance || 6) * 16 * 1.02);

    this.drawCalls = 0;
    this.triangles = 0;
    this.visibleChunks = 0;
    const rd = this.settings?.renderDistance || 6;
    const pcx = Math.floor(player.pos[0] / 16);
    const pcz = Math.floor(player.pos[2] / 16);
    const visible = [];
    for (const chunk of world.chunks.values()) {
      if (Math.abs(chunk.cx - pcx) > rd + 1 || Math.abs(chunk.cz - pcz) > rd + 1) continue;
      const entry = this.chunkMeshes.get(chunk.key);
      if (!entry) continue;
      visible.push(entry);
    }
    this.visibleChunks = visible.length;
    for (const entry of visible) {
      if (!entry.opaque) continue;
      gl.bindVertexArray(entry.opaque.vao);
      gl.drawElements(gl.TRIANGLES, entry.opaque.count, gl.UNSIGNED_INT, 0);
      this.drawCalls++;
      this.triangles += entry.opaque.count / 3;
    }
    gl.disable(gl.CULL_FACE);
    for (const entry of visible) {
      if (!entry.cutout) continue;
      gl.bindVertexArray(entry.cutout.vao);
      gl.drawElements(gl.TRIANGLES, entry.cutout.count, gl.UNSIGNED_INT, 0);
      this.drawCalls++;
      this.triangles += entry.cutout.count / 3;
    }

    // 实体与粒子
    const positions = [];
    const colors = [];
    const pushBox = (cx, cy, cz, sx, sy, sz, color) => {
      const hx = sx / 2, hy = sy / 2, hz = sz / 2;
      const c = color;
      const quads = [
        [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
        [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
        [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
        [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]],
        [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
        [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
      ];
      for (const q of quads) {
        const pts = q.map(([x, y, z]) => [cx + (x ? hx : -hx), cy + (y ? hy : -hy), cz + (z ? hz : -hz)]);
        const tris = [0, 1, 2, 0, 2, 3];
        for (const i of tris) {
          positions.push(...pts[i]);
          colors.push(c[0], c[1], c[2]);
        }
      }
    };
    const entityList = [...remotePlayers, ...entities];
    for (const e of entityList) {
      if (e.dead) continue;
      let color = [0.8, 0.5, 0.4];
      if (e.kind === 'pig' || e.type === 'pig') color = [0.95, 0.6, 0.62];
      else if (e.kind === 'sheep' || e.type === 'sheep') color = [0.92, 0.92, 0.88];
      else if (e.kind === 'zombie' || e.type === 'zombie') color = [0.35, 0.62, 0.3];
      else if (e.name) color = [0.30, 0.55, 0.95];
      const x = e.x, y = e.y, z = e.z;
      pushBox(x, y + 0.6, z, 0.55, 1.0, 0.3, color);
      pushBox(x, y + 1.35, z, 0.45, 0.45, 0.45, color.map((v) => Math.min(1, v + 0.12)));
      pushBox(x - 0.17, y + 0.15, z, 0.2, 0.55, 0.25, [0.2, 0.25, 0.4]);
      pushBox(x + 0.17, y + 0.15, z, 0.2, 0.55, 0.25, [0.2, 0.25, 0.4]);
    }
    for (const p of particles) {
      const life = clamp(p.life / (p.maxLife || 0.6), 0, 1);
      pushBox(p.x, p.y, p.z, 0.09, 0.09, 0.09, p.color || [1, 1, 1]);
    }
    if (positions.length) {
      gl.useProgram(this.programColor);
      gl.uniformMatrix4fv(this.colorUniforms.uProj, false, proj);
      gl.uniformMatrix4fv(this.colorUniforms.uView, false, view);
      gl.uniform1f(this.colorUniforms.uAlpha, 1);
      gl.bindVertexArray(this.colorVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.colorPos);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.colorCol);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(colors), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, positions.length / 3);
      this.drawCalls++;
      this.triangles += positions.length / 9;
    }

    // 选中线框
    if (target) {
      const p = [];
      const x0 = target.x, y0 = target.y, z0 = target.z;
      const x1 = x0 + 1, y1 = y0 + 1, z1 = z0 + 1;
      const edges = [
        [x0, y0, z0, x1, y0, z0], [x1, y0, z0, x1, y0, z1], [x1, y0, z1, x0, y0, z1], [x0, y0, z1, x0, y0, z0],
        [x0, y1, z0, x1, y1, z0], [x1, y1, z0, x1, y1, z1], [x1, y1, z1, x0, y1, z1], [x0, y1, z1, x0, y1, z0],
        [x0, y0, z0, x0, y1, z0], [x1, y0, z0, x1, y1, z0], [x1, y0, z1, x1, y1, z1], [x0, y0, z1, x0, y1, z1],
      ];
      for (const e of edges) {
        p.push(e[0], e[1], e[2], e[3], e[4], e[5]);
      }
      gl.useProgram(this.programColor);
      gl.uniformMatrix4fv(this.colorUniforms.uProj, false, proj);
      gl.uniformMatrix4fv(this.colorUniforms.uView, false, view);
      gl.uniform1f(this.colorUniforms.uAlpha, 0.9);
      gl.bindVertexArray(this.colorVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.colorPos);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(p), gl.DYNAMIC_DRAW);
      const lineColors = [];
      for (let i = 0; i < p.length / 3; i++) lineColors.push(0.05, 0.05, 0.05);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.colorCol);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lineColors), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.LINES, 0, p.length / 3);
      this.drawCalls++;
    }

    // 透明方块（水/玻璃）
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.programTerrain);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.uniformMatrix4fv(this.terrainUniforms.uProj, false, proj);
    gl.uniformMatrix4fv(this.terrainUniforms.uView, false, view);
    for (const entry of visible) {
      if (!entry.transparent) continue;
      gl.bindVertexArray(entry.transparent.vao);
      gl.drawElements(gl.TRIANGLES, entry.transparent.count, gl.UNSIGNED_INT, 0);
      this.drawCalls++;
      this.triangles += entry.transparent.count / 3;
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  project(point, player, width, height) {
    // 预留：将世界坐标投影到屏幕，用于名称标签
    return null;
  }
}

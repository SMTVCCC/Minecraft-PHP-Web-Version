/**
 * WebGL2 渲染器：地形、天空、实体、粒子、选中框、后处理。
 */
import {
  mat4, createProgram, clamp, lerp, smoothstep,
} from '../core/util.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from './world.js';

const TERRAIN_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in float aLight;
uniform mat4 uVP;
uniform vec3 uCamPos;
out vec2 vUV;
out float vLight;
out float vDist;
void main() {
  vUV = aUV;
  vLight = aLight;
  vDist = length(aPos - uCamPos);
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const TERRAIN_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in float vLight;
in float vDist;
uniform sampler2D uAtlas;
uniform vec3 uFogColor;
uniform vec3 uAmbient;
uniform float uFogStart;
uniform float uFogEnd;
uniform float uAlphaTest;
uniform float uAlpha;
out vec4 outColor;
void main() {
  vec4 tex = texture(uAtlas, vUV);
  if (tex.a < uAlphaTest) discard;
  vec3 color = tex.rgb * vLight * uAmbient;
  float fog = clamp((vDist - uFogStart) / max(uFogEnd - uFogStart, 1.0), 0.0, 1.0);
  fog = fog * fog * (3.0 - 2.0 * fog);
  color = mix(color, uFogColor, fog);
  outColor = vec4(color, tex.a * uAlpha);
}`;

const SKY_VS = `#version 300 es
out vec2 vNdc;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vNdc = pos[gl_VertexID];
  gl_Position = vec4(pos[gl_VertexID], 0.99999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvVP;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uDaylight;
uniform float uClouds;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 4; i++) {
    v += vnoise(p) * a;
    p = p * 2.03 + vec2(19.1, 7.3);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec4 p = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(p.xyz / p.w - uCamPos);

  vec3 zenithDay = vec3(0.20, 0.42, 0.78);
  vec3 horizonDay = vec3(0.72, 0.86, 0.97);
  vec3 zenithNight = vec3(0.008, 0.015, 0.045);
  vec3 horizonNight = vec3(0.045, 0.075, 0.14);
  float dayF = uDaylight;

  vec3 zenith = mix(zenithNight, zenithDay, dayF);
  vec3 horizon = mix(horizonNight, horizonDay, dayF);

  float sunset = (1.0 - smoothstep(0.0, 0.35, abs(uSunDir.y))) * smoothstep(0.1, 0.55, dayF);
  horizon = mix(horizon, vec3(0.98, 0.55, 0.28), sunset * 0.65);
  zenith = mix(zenith, vec3(0.55, 0.42, 0.55), sunset * 0.28);

  float elev = clamp(dir.y, -1.0, 1.0);
  float t = pow(clamp(elev * 1.15 + 0.12, 0.0, 1.0), 0.6);
  vec3 col = mix(horizon, zenith, t);

  // 星空
  float night = 1.0 - smoothstep(0.0, 0.45, dayF);
  if (night > 0.01 && dir.y > -0.05) {
    vec2 sp = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0)));
    vec2 grid = floor(sp * 140.0);
    float h = hash21(grid);
    float star = smoothstep(0.986, 0.999, h);
    float twinkle = 0.65 + 0.35 * sin(uTime * 2.0 + h * 40.0);
    col += vec3(star * twinkle * night * 1.1);
  }

  // 太阳
  float sd = dot(dir, normalize(uSunDir));
  float sunDisc = smoothstep(0.9975, 0.9992, sd);
  col += vec3(1.0, 0.92, 0.68) * sunDisc * 2.2;
  col += vec3(1.0, 0.62, 0.3) * pow(max(sd, 0.0), 120.0) * 0.35;
  col += vec3(1.0, 0.75, 0.45) * pow(max(sd, 0.0), 8.0) * 0.06;

  // 月亮
  float md = dot(dir, normalize(-uSunDir));
  float moonDisc = smoothstep(0.9983, 0.9994, md);
  col += vec3(0.82, 0.88, 1.0) * moonDisc * night * 1.4;
  col += vec3(0.5, 0.62, 0.95) * pow(max(md, 0.0), 160.0) * 0.18 * night;

  // 云层
  if (uClouds > 0.5 && dir.y > 0.012) {
    float cloudY = 118.0;
    float dist = (cloudY - uCamPos.y) / dir.y;
    if (dist > 0.0 && dist < 2600.0) {
      vec2 cp = uCamPos.xz + dir.xz * dist;
      cp += vec2(uTime * 1.6, uTime * 0.45);
      float n = fbm(cp * 0.0035);
      float mask = smoothstep(0.50, 0.63, n);
      mask *= 1.0 - smoothstep(650.0, 2600.0, dist);
      mask *= smoothstep(0.0, 0.07, dir.y);
      vec3 cloudCol = mix(vec3(0.32, 0.38, 0.5), vec3(1.0, 1.0, 1.0), dayF);
      cloudCol = mix(cloudCol, vec3(1.0, 0.72, 0.5), sunset * 0.5);
      col = mix(col, cloudCol, mask * 0.8);
    }
  }

  outColor = vec4(col, 1.0);
}`;

const ENTITY_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
uniform mat4 uVP;
uniform mat4 uModel;
uniform vec3 uCamPos;
out vec3 vNormal;
out float vDist;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vNormal = mat3(uModel) * aNormal;
  vDist = length(world.xyz - uCamPos);
  gl_Position = uVP * world;
}`;

const ENTITY_FS = `#version 300 es
precision highp float;
in vec3 vNormal;
in float vDist;
uniform vec3 uColor;
uniform vec3 uAmbient;
uniform vec3 uFogColor;
uniform float uFogStart;
uniform float uFogEnd;
out vec4 outColor;
void main() {
  vec3 n = normalize(vNormal);
  float l = 0.55 + 0.45 * max(dot(n, normalize(vec3(0.45, 0.9, 0.3))), 0.0);
  vec3 color = uColor * l * uAmbient;
  float fog = clamp((vDist - uFogStart) / max(uFogEnd - uFogStart, 1.0), 0.0, 1.0);
  color = mix(color, uFogColor, fog * fog);
  outColor = vec4(color, 1.0);
}`;

const PARTICLE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in float aAlpha;
uniform mat4 uVP;
out vec2 vUV;
out float vAlpha;
out float vDist;
void main() {
  vUV = aUV;
  vAlpha = aAlpha;
  vDist = length(aPos);
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const PARTICLE_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in float vAlpha;
in float vDist;
uniform sampler2D uAtlas;
out vec4 outColor;
void main() {
  vec4 tex = texture(uAtlas, vUV);
  if (tex.a < 0.2) discard;
  outColor = vec4(tex.rgb, tex.a * vAlpha);
}`;

const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
uniform mat4 uModel;
void main() {
  gl_Position = uVP * uModel * vec4(aPos, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;

const POST_VS = `#version 300 es
out vec2 vUV;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vUV = pos[gl_VertexID] * 0.5 + 0.5;
  gl_Position = vec4(pos[gl_VertexID], 0.0, 1.0);
}`;

const POST_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uScene;
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;
uniform vec3 uTint;
uniform float uTintAmount;
out vec4 outColor;
void main() {
  vec3 c = texture(uScene, vUV).rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  c = mix(c, c * uTint, uTintAmount);
  vec2 d = vUV - 0.5;
  float vig = 1.0 - smoothstep(0.25, 0.85, length(d));
  c *= mix(1.0, vig, uVignette);
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const BOX_VERTICES = (() => {
  const v = [];
  const edges = [
    [0, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 1], [1, 0, 1, 0, 0, 1], [0, 0, 1, 0, 0, 0],
    [0, 1, 0, 1, 1, 0], [1, 1, 0, 1, 1, 1], [1, 1, 1, 0, 1, 1], [0, 1, 1, 0, 1, 0],
    [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [1, 0, 1, 1, 1, 1], [0, 0, 1, 0, 1, 1],
  ];
  for (const e of edges) v.push(...e);
  return new Float32Array(v);
})();

function cubeGeometry() {
  const positions = [];
  const normals = [];
  const faces = [
    [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 0]],
    [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0], [-1, 0, 0]],
    [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], [0, -1, 0]],
    [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]],
    [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, -1]],
  ];
  for (const f of faces) {
    const n = f[4];
    for (const idx of [0, 1, 2, 0, 2, 3]) {
      positions.push(...f[idx]);
      normals.push(...n);
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

export class Renderer {
  constructor(canvas, atlas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false, alpha: false, depth: true, stencil: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 不可用');
    this.gl = gl;
    this.atlas = atlas;
    this.setupPrograms();
    this.setupGeometry();
    this.setupAtlas(atlas);
    this.chunks = new Map();
    this.width = 1;
    this.height = 1;
    this.drawCalls = 0;
    this.triangles = 0;
    this.visibleChunks = 0;
    this.settings = {
      renderDistance: 6, fov: 75, clouds: true, postFx: true, resScale: 1, smoothLighting: true,
    };
    this.skyInfo = { daylight: 1, sunDir: [0, 1, 0], fogColor: [0.7, 0.85, 0.95], ambient: [1, 1, 1] };
    this.postTint = [1, 1, 1];
    this.postTintAmount = 0;
    this.postSaturation = 1.05;
    this.postContrast = 1.02;
    this.postVignette = 0.35;
    this.camera = { x: 0, y: 70, z: 0, yaw: 0, pitch: 0, fov: 75, underwater: false };
    this.vp = mat4.create();
    this.view = mat4.create();
    this.proj = mat4.create();
    this.invVP = mat4.create();
    this.planes = [];
    this.frame = 0;
    this.vaoPost = gl.createVertexArray();
    this.fbo = null;
    this.fboTexture = null;
    this.fboDepth = null;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  }

  setupPrograms() {
    const gl = this.gl;
    this.programs = {
      terrain: createProgram(gl, TERRAIN_VS, TERRAIN_FS, 'terrain'),
      sky: createProgram(gl, SKY_VS, SKY_FS, 'sky'),
      entity: createProgram(gl, ENTITY_VS, ENTITY_FS, 'entity'),
      particle: createProgram(gl, PARTICLE_VS, PARTICLE_FS, 'particle'),
      line: createProgram(gl, LINE_VS, LINE_FS, 'line'),
      post: createProgram(gl, POST_VS, POST_FS, 'post'),
    };
    this.uniforms = {};
    for (const [name, prog] of Object.entries(this.programs)) {
      const map = {};
      const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) {
        const info = gl.getActiveUniform(prog, i);
        if (info) map[info.name] = gl.getUniformLocation(prog, info.name);
      }
      this.uniforms[name] = map;
    }
  }

  setupGeometry() {
    const gl = this.gl;
    // 选中框
    this.lineVAO = gl.createVertexArray();
    this.lineVBO = gl.createBuffer();
    gl.bindVertexArray(this.lineVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVBO);
    gl.bufferData(gl.ARRAY_BUFFER, BOX_VERTICES, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // 实体立方体
    const { positions, normals } = cubeGeometry();
    this.cubeVAO = gl.createVertexArray();
    this.cubeVBO = gl.createBuffer();
    this.cubeNBO = gl.createBuffer();
    gl.bindVertexArray(this.cubeVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeVBO);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeNBO);
    gl.bufferData(gl.ARRAY_BUFFER, normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // 粒子动态缓冲
    this.particleVAO = gl.createVertexArray();
    this.particleVBO = gl.createBuffer();
    gl.bindVertexArray(this.particleVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVBO);
    gl.bufferData(gl.ARRAY_BUFFER, 6 * 4 * 3000, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);
    gl.bindVertexArray(null);

    this.skyVAO = gl.createVertexArray();
    this.postVAO = gl.createVertexArray();
  }

  setupAtlas(atlas) {
    const gl = this.gl;
    this.atlas = atlas;
    if (!this.atlasTexture) this.atlasTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // 图集使用纯 NEAREST，避免 mipmap 跨贴图采样造成接缝
  }

  setSettings(settings) {
    this.settings = Object.assign(this.settings, settings);
  }

  /** 计算天空 / 雾 / 环境光 */
  updateSky(dayTime) {
    const angle = dayTime * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunDir = [Math.cos(angle) * 0.92, sunY, 0.34];
    const len = Math.hypot(...sunDir);
    sunDir[0] /= len; sunDir[1] /= len; sunDir[2] /= len;
    const daylight = smoothstep(-0.14, 0.28, sunY);
    const sunset = smoothstep(0.35, 0.0, Math.abs(sunY)) * smoothstep(0.1, 0.55, daylight);
    const dayHorizon = [0.72, 0.86, 0.97];
    const nightHorizon = [0.045, 0.075, 0.14];
    const fog = [
      lerp(nightHorizon[0], dayHorizon[0], daylight),
      lerp(nightHorizon[1], dayHorizon[1], daylight),
      lerp(nightHorizon[2], dayHorizon[2], daylight),
    ];
    fog[0] = lerp(fog[0], 0.98, sunset * 0.5);
    fog[1] = lerp(fog[1], 0.56, sunset * 0.5);
    fog[2] = lerp(fog[2], 0.30, sunset * 0.5);
    const ambient = [
      lerp(0.34, 1.0, daylight) + sunset * 0.08,
      lerp(0.38, 1.0, daylight) + sunset * 0.03,
      lerp(0.52, 1.0, daylight) - sunset * 0.04,
    ];
    this.skyInfo = { daylight, sunDir, fogColor: fog, ambient, sunY };
    return this.skyInfo;
  }

  resize(cssWidth, cssHeight, scale = 1) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetScale = clamp(dpr * scale, 0.5, 2.5);
    const w = Math.max(2, Math.round(cssWidth * targetScale));
    const h = Math.max(2, Math.round(cssHeight * targetScale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.style.width = cssWidth + 'px';
      this.canvas.style.height = cssHeight + 'px';
      this.destroyFBO();
    }
    this.width = w;
    this.height = h;
  }

  setupFBO() {
    const gl = this.gl;
    if (this.fbo) return;
    this.fbo = gl.createFramebuffer();
    this.fboTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fboTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fboDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, this.width, this.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTexture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.fboDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  destroyFBO() {
    const gl = this.gl;
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    if (this.fboTexture) gl.deleteTexture(this.fboTexture);
    if (this.fboDepth) gl.deleteRenderbuffer(this.fboDepth);
    this.fbo = null;
    this.fboTexture = null;
    this.fboDepth = null;
  }

  updateCamera(camera) {
    this.camera = camera;
    const dir = [
      -Math.sin(camera.yaw) * Math.cos(camera.pitch),
      Math.sin(camera.pitch),
      -Math.cos(camera.yaw) * Math.cos(camera.pitch),
    ];
    const eye = [camera.x, camera.y, camera.z];
    mat4.perspective(this.proj, (camera.fov * Math.PI) / 180, this.width / this.height, 0.08, 900);
    mat4.lookAt(this.view, eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], [0, 1, 0]);
    mat4.multiply(this.vp, this.proj, this.view);
    mat4.invert(this.invVP, this.vp);
    this.planes = this.extractPlanes(this.vp);
  }

  extractPlanes(m) {
    return [
      [m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]],
      [m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]],
      [m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]],
      [m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]],
      [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]],
      [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]],
    ];
  }

  isBoxVisible(minX, minY, minZ, maxX, maxY, maxZ) {
    for (const p of this.planes) {
      const px = p[0] >= 0 ? maxX : minX;
      const py = p[1] >= 0 ? maxY : minY;
      const pz = p[2] >= 0 ? maxZ : minZ;
      if (p[0] * px + p[1] * py + p[2] * pz + p[3] < 0) return false;
    }
    return true;
  }

  /* ---------------- 区块管理 ---------------- */
  uploadChunk(chunk, mesh, version) {
    const gl = this.gl;
    const key = chunk.key;
    const old = this.chunks.get(key);
    if (old && old.version === version) return;
    if (old) this.disposeChunkPasses(old);
    const entry = {
      key,
      version,
      cx: chunk.cx,
      cz: chunk.cz,
      passes: {},
      minX: chunk.cx * CHUNK_SIZE,
      maxX: chunk.cx * CHUNK_SIZE + CHUNK_SIZE,
      minZ: chunk.cz * CHUNK_SIZE,
      maxZ: chunk.cz * CHUNK_SIZE + CHUNK_SIZE,
      minY: 0,
      maxY: WORLD_HEIGHT,
    };
    for (const pass of ['opaque', 'cutout', 'transparent']) {
      const data = mesh[pass];
      if (!data) continue;
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      const ibo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      entry.passes[pass] = { vao, vbo, ibo, count: data.indexCount, triangles: data.indexCount / 3 };
    }
    this.chunks.set(key, entry);
  }

  disposeChunkPasses(entry) {
    const gl = this.gl;
    for (const pass of Object.values(entry.passes)) {
      gl.deleteVertexArray(pass.vao);
      gl.deleteBuffer(pass.vbo);
      gl.deleteBuffer(pass.ibo);
    }
    entry.passes = {};
  }

  removeChunk(key) {
    const entry = this.chunks.get(key);
    if (!entry) return;
    this.disposeChunkPasses(entry);
    this.chunks.delete(key);
  }

  clearChunks() {
    for (const key of Array.from(this.chunks.keys())) this.removeChunk(key);
  }

  /* ---------------- 绘制 ---------------- */
  render(state) {
    const gl = this.gl;
    const dt = state.dt || 0.016;
    this.frame++;
    this.drawCalls = 0;
    this.triangles = 0;
    this.visibleChunks = 0;
    this.updateCamera(state.camera);
    const sky = this.updateSky(state.dayTime);
    if (state.shaderPack) {
      if (state.shaderPack.saturation !== undefined) this.postSaturation = state.shaderPack.saturation;
      if (state.shaderPack.contrast !== undefined) this.postContrast = state.shaderPack.contrast;
      if (state.shaderPack.vignette !== undefined) this.postVignette = state.shaderPack.vignette;
      if (state.shaderPack.tint) { this.postTint = state.shaderPack.tint; this.postTintAmount = state.shaderPack.tintAmount ?? 0.12; }
      else this.postTintAmount = 0;
    } else {
      this.postSaturation = 1.05;
      this.postContrast = 1.02;
      this.postVignette = 0.35;
      this.postTintAmount = 0;
    }

    const usePost = !!this.settings.postFx;
    if (usePost) this.setupFBO();

    gl.bindFramebuffer(gl.FRAMEBUFFER, usePost ? this.fbo : null);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(sky.fogColor[0], sky.fogColor[1], sky.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    this.drawSky(sky);

    const rd = this.settings.renderDistance;
    const maxDist = rd * CHUNK_SIZE + 24;
    const cam = this.camera;
    const fogStart = cam.underwater ? 1 : maxDist * 0.62;
    const fogEnd = cam.underwater ? 24 : maxDist * 0.98;
    const fogColor = cam.underwater ? [0.06, 0.22, 0.38] : sky.fogColor;
    const ambient = cam.underwater ? [sky.ambient[0] * 0.6, sky.ambient[1] * 0.75, sky.ambient[2]] : sky.ambient;

    gl.useProgram(this.programs.terrain);
    const tu = this.uniforms.terrain;
    gl.uniformMatrix4fv(tu.uVP, false, this.vp);
    gl.uniform3f(tu.uCamPos, cam.x, cam.y, cam.z);
    gl.uniform3f(tu.uFogColor, fogColor[0], fogColor[1], fogColor[2]);
    gl.uniform3f(tu.uAmbient, ambient[0], ambient[1], ambient[2]);
    gl.uniform1f(tu.uFogStart, fogStart);
    gl.uniform1f(tu.uFogEnd, fogEnd);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.uniform1i(tu.uAtlas, 0);

    // 可见区块收集
    const visible = [];
    for (const entry of this.chunks.values()) {
      const dx = (entry.minX + 8) - cam.x;
      const dz = (entry.minZ + 8) - cam.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist + 16) continue;
      if (!this.isBoxVisible(entry.minX, entry.minY, entry.minZ, entry.maxX, entry.maxY, entry.maxZ)) continue;
      visible.push({ entry, dist });
    }
    visible.sort((a, b) => a.dist - b.dist);
    this.visibleChunks = visible.length;

    // 不透明
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.uniform1f(tu.uAlphaTest, 0.5);
    gl.uniform1f(tu.uAlpha, 1);
    gl.depthMask(true);
    for (const { entry } of visible) {
      const pass = entry.passes.opaque;
      if (!pass) continue;
      gl.bindVertexArray(pass.vao);
      gl.drawElements(gl.TRIANGLES, pass.count, gl.UNSIGNED_INT, 0);
      this.drawCalls++;
      this.triangles += pass.triangles;
    }

    // 镂空（树叶、花草、玻璃）
    gl.disable(gl.CULL_FACE);
    gl.uniform1f(tu.uAlphaTest, 0.5);
    gl.uniform1f(tu.uAlpha, 1);
    for (const { entry } of visible) {
      const pass = entry.passes.cutout;
      if (!pass) continue;
      gl.bindVertexArray(pass.vao);
      gl.drawElements(gl.TRIANGLES, pass.count, gl.UNSIGNED_INT, 0);
      this.drawCalls++;
      this.triangles += pass.triangles;
    }

    // 实体（其他玩家 / 生物）
    if (state.entities && state.entities.length) this.drawEntities(state, fogColor, fogStart, fogEnd, ambient);

    // 粒子
    if (state.particles && state.particles.length) this.drawParticles(state.particles, dt);

    // 透明（水、岩浆）
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.useProgram(this.programs.terrain);
    gl.uniformMatrix4fv(tu.uVP, false, this.vp);
    gl.uniform3f(tu.uCamPos, cam.x, cam.y, cam.z);
    gl.uniform3f(tu.uFogColor, fogColor[0], fogColor[1], fogColor[2]);
    gl.uniform3f(tu.uAmbient, ambient[0], ambient[1], ambient[2]);
    gl.uniform1f(tu.uFogStart, fogStart);
    gl.uniform1f(tu.uFogEnd, fogEnd);
    gl.uniform1f(tu.uAlphaTest, 0.02);
    gl.uniform1f(tu.uAlpha, 0.82);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.uniform1i(tu.uAtlas, 0);
    for (let i = visible.length - 1; i >= 0; i--) {
      const { entry } = visible[i];
      const pass = entry.passes.transparent;
      if (!pass) continue;
      gl.bindVertexArray(pass.vao);
      gl.drawElements(gl.TRIANGLES, pass.count, gl.UNSIGNED_INT, 0);
      this.drawCalls++;
      this.triangles += pass.triangles;
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    // 选中框
    if (state.selection) this.drawSelection(state.selection);

    // 后处理
    if (usePost) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      gl.disable(gl.DEPTH_TEST);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const pu = this.uniforms.post;
      gl.useProgram(this.programs.post);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboTexture);
      gl.uniform1i(pu.uScene, 0);
      gl.uniform1f(pu.uSaturation, this.postSaturation);
      gl.uniform1f(pu.uContrast, this.postContrast);
      gl.uniform1f(pu.uVignette, cam.underwater ? 0.7 : this.postVignette);
      gl.uniform3f(pu.uTint, this.postTint[0], this.postTint[1], this.postTint[2]);
      gl.uniform1f(pu.uTintAmount, this.postTintAmount + (cam.underwater ? 0.55 : 0));
      gl.bindVertexArray(this.postVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.enable(gl.DEPTH_TEST);
    }
  }

  drawSky(sky) {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.programs.sky);
    const u = this.uniforms.sky;
    gl.uniformMatrix4fv(u.uInvVP, false, this.invVP);
    gl.uniform3f(u.uCamPos, this.camera.x, this.camera.y, this.camera.z);
    gl.uniform3f(u.uSunDir, sky.sunDir[0], sky.sunDir[1], sky.sunDir[2]);
    gl.uniform1f(u.uTime, performance.now() / 1000);
    gl.uniform1f(u.uDaylight, sky.daylight);
    gl.uniform1f(u.uClouds, this.settings.clouds ? 1 : 0);
    gl.bindVertexArray(this.skyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    this.drawCalls++;
  }

  drawSelection(sel) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.programs.line);
    const u = this.uniforms.line;
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    const model = mat4.create();
    mat4.translate(model, model, [sel.x - 0.003 + 0.5, sel.y - 0.003 + 0.5, sel.z - 0.003 + 0.5]);
    mat4.scale(model, model, [1.006, 1.006, 1.006]);
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform4f(u.uColor, 0.05, 0.05, 0.05, 0.55);
    gl.bindVertexArray(this.lineVAO);
    gl.drawArrays(gl.LINES, 0, BOX_VERTICES.length / 3);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    this.drawCalls++;
  }

  drawEntities(state, fogColor, fogStart, fogEnd, ambient) {
    const gl = this.gl;
    const u = this.uniforms.entity;
    gl.useProgram(this.programs.entity);
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform3f(u.uCamPos, this.camera.x, this.camera.y, this.camera.z);
    gl.uniform3f(u.uAmbient, ambient[0], ambient[1], ambient[2]);
    gl.uniform3f(u.uFogColor, fogColor[0], fogColor[1], fogColor[2]);
    gl.uniform1f(u.uFogStart, fogStart);
    gl.uniform1f(u.uFogEnd, fogEnd);
    gl.bindVertexArray(this.cubeVAO);
    gl.enable(gl.CULL_FACE);
    const t = performance.now() / 1000;
    for (const e of state.entities) {
      const dx = e.x - this.camera.x;
      const dz = e.z - this.camera.z;
      if (dx * dx + dz * dz > 80 * 80) continue;
      if (e.hidden) continue;
      if (e.kind === 'player') this.drawPlayerAvatar(e, t);
      else if (e.kind === 'pig') this.drawPig(e, t);
      else if (e.kind === 'sheep') this.drawSheep(e, t);
      else if (e.kind === 'zombie') this.drawZombie(e, t);
    }
    gl.bindVertexArray(null);
  }

  box(x, y, z, sx, sy, sz, color, yaw = 0, rx = 0, rz = 0) {
    const gl = this.gl;
    const u = this.uniforms.entity;
    const m = mat4.create();
    mat4.translate(m, m, [x, y, z]);
    if (yaw) mat4.rotateY(m, m, yaw);
    if (rx) mat4.rotateX(m, m, rx);
    if (rz) mat4.rotateZ(m, m, rz);
    mat4.scale(m, m, [sx, sy, sz]);
    gl.uniformMatrix4fv(u.uModel, false, m);
    gl.uniform3f(u.uColor, color[0], color[1], color[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
    this.drawCalls++;
    this.triangles += 12;
  }

  drawPlayerAvatar(e, t) {
    const swing = Math.sin((e.walk || 0) * 6) * 0.5;
    const yaw = e.yaw || 0;
    const skin = e.skin || [0.79, 0.61, 0.46];
    const shirt = e.shirt || [0.24, 0.6, 0.84];
    const pants = e.pants || [0.18, 0.28, 0.45];
    const x = e.x;
    const y = e.y;
    const z = e.z;
    this.box(x, y + 1.42, z, 0.5, 0.5, 0.5, skin, -yaw);
    this.box(x, y + 1.02, z, 0.5, 0.68, 0.3, shirt, -yaw);
    // 手臂
    this.box(x + Math.cos(yaw) * 0.33, y + 1.02, z - Math.sin(yaw) * 0.33, 0.18, 0.66, 0.18, skin, -yaw, swing);
    this.box(x - Math.cos(yaw) * 0.33, y + 1.02, z + Math.sin(yaw) * 0.33, 0.18, 0.66, 0.18, skin, -yaw, -swing);
    // 腿部
    this.box(x + Math.cos(yaw) * 0.13, y + 0.34, z - Math.sin(yaw) * 0.13, 0.2, 0.68, 0.22, pants, -yaw, -swing * 0.8);
    this.box(x - Math.cos(yaw) * 0.13, y + 0.34, z + Math.sin(yaw) * 0.13, 0.2, 0.68, 0.22, pants, -yaw, swing * 0.8);
  }

  drawPig(e, t) {
    const yaw = -(e.yaw || 0);
    const x = e.x;
    const y = e.y;
    const z = e.z;
    const body = [0.94, 0.55, 0.55];
    const snout = [0.85, 0.4, 0.45];
    this.box(x, y + 0.55, z, 0.62, 0.55, 0.9, body, yaw);
    this.box(x, y + 0.68, z + 0.55, 0.42, 0.42, 0.32, body, yaw);
    this.box(x, y + 0.64, z + 0.73, 0.18, 0.14, 0.08, snout, yaw);
    this.box(x + 0.2, y + 0.2, z + 0.3, 0.18, 0.4, 0.18, body, yaw);
    this.box(x - 0.2, y + 0.2, z + 0.3, 0.18, 0.4, 0.18, body, yaw);
    this.box(x + 0.2, y + 0.2, z - 0.3, 0.18, 0.4, 0.18, body, yaw);
    this.box(x - 0.2, y + 0.2, z - 0.3, 0.18, 0.4, 0.18, body, yaw);
  }

  drawSheep(e, t) {
    const yaw = -(e.yaw || 0);
    const x = e.x;
    const y = e.y;
    const z = e.z;
    const wool = [0.92, 0.92, 0.88];
    const face = [0.78, 0.7, 0.62];
    this.box(x, y + 0.7, z, 0.7, 0.65, 1.0, wool, yaw);
    this.box(x, y + 0.82, z + 0.58, 0.38, 0.34, 0.3, face, yaw);
    this.box(x + 0.22, y + 0.22, z + 0.32, 0.16, 0.44, 0.16, face, yaw);
    this.box(x - 0.22, y + 0.22, z + 0.32, 0.16, 0.44, 0.16, face, yaw);
    this.box(x + 0.22, y + 0.22, z - 0.32, 0.16, 0.44, 0.16, face, yaw);
    this.box(x - 0.22, y + 0.22, z - 0.32, 0.16, 0.44, 0.16, face, yaw);
  }

  drawZombie(e, t) {
    const swing = Math.sin((e.walk || 0) * 5) * 0.55;
    const yaw = -(e.yaw || 0);
    const x = e.x;
    const y = e.y;
    const z = e.z;
    const skin = [0.4, 0.62, 0.36];
    const shirt = [0.16, 0.38, 0.52];
    const pants = [0.2, 0.22, 0.36];
    this.box(x, y + 1.42, z, 0.5, 0.5, 0.5, skin, yaw);
    this.box(x, y + 1.02, z, 0.5, 0.68, 0.3, shirt, yaw);
    this.box(x + Math.cos(yaw) * 0.33, y + 1.05, z - Math.sin(yaw) * 0.33, 0.18, 0.66, 0.18, skin, yaw, Math.PI / 2 + swing * 0.2);
    this.box(x - Math.cos(yaw) * 0.33, y + 1.05, z + Math.sin(yaw) * 0.33, 0.18, 0.66, 0.18, skin, yaw, Math.PI / 2 - swing * 0.2);
    this.box(x + Math.cos(yaw) * 0.13, y + 0.34, z - Math.sin(yaw) * 0.13, 0.2, 0.68, 0.22, pants, yaw, -swing);
    this.box(x - Math.cos(yaw) * 0.13, y + 0.34, z + Math.sin(yaw) * 0.13, 0.2, 0.68, 0.22, pants, yaw, swing);
  }

  drawParticles(particles, dt) {
    const gl = this.gl;
    if (!this.particleData || this.particleData.length < particles.length * 24) {
      this.particleData = new Float32Array(Math.max(particles.length * 24, 6000));
    }
    const cam = this.camera;
    const rightX = Math.cos(cam.yaw);
    const rightZ = -Math.sin(cam.yaw);
    let offset = 0;
    const atlas = this.atlas;
    const max = Math.min(particles.length, 1200);
    for (let i = 0; i < max; i++) {
      const p = particles[i];
      const size = p.size || 0.08;
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      const [u0, v0, u1, v1] = atlas.getUV(p.tile || 0);
      const x = p.x - rightX * size;
      const z = p.z - rightZ * size;
      const x2 = p.x + rightX * size;
      const z2 = p.z + rightZ * size;
      const y0 = p.y - size;
      const y1 = p.y + size;
      // 两个三角形组成 billboard
      this.particleData.set([
        x, y0, z, u0, v1, alpha,
        x2, y0, z2, u1, v1, alpha,
        x2, y1, z2, u1, v0, alpha,
        x, y0, z, u0, v1, alpha,
        x2, y1, z2, u1, v0, alpha,
        x, y1, z, u0, v0, alpha,
      ], offset);
      offset += 36;
    }
    if (offset === 0) return;
    gl.useProgram(this.programs.particle);
    const u = this.uniforms.particle;
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.uniform1i(u.uAtlas, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.particleVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVBO);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.particleData.subarray(0, offset));
    gl.drawArrays(gl.TRIANGLES, 0, offset / 6);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    this.drawCalls++;
    this.triangles += offset / 18;
  }

  /** 世界坐标 -> 屏幕像素坐标 */
  project(x, y, z) {
    const v = [x, y, z];
    const m = this.vp;
    const w = m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15];
    if (w <= 0) return null;
    const nx = (m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12]) / w;
    const ny = (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13]) / w;
    if (nx < -1.1 || nx > 1.1 || ny < -1.1 || ny > 1.1) return null;
    return {
      x: (nx * 0.5 + 0.5) * window.innerWidth,
      y: (-ny * 0.5 + 0.5) * window.innerHeight,
      depth: w,
    };
  }

  screenshot() {
    try {
      return this.canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  dispose() {
    const gl = this.gl;
    this.clearChunks();
    this.destroyFBO();
    for (const prog of Object.values(this.programs)) gl.deleteProgram(prog);
    gl.deleteTexture(this.atlasTexture);
    gl.deleteVertexArray(this.lineVAO);
    gl.deleteVertexArray(this.cubeVAO);
    gl.deleteVertexArray(this.particleVAO);
    gl.deleteVertexArray(this.skyVAO);
    gl.deleteVertexArray(this.postVAO);
    gl.deleteBuffer(this.lineVBO);
    gl.deleteBuffer(this.cubeVBO);
    gl.deleteBuffer(this.cubeNBO);
    gl.deleteBuffer(this.particleVBO);
  }
}

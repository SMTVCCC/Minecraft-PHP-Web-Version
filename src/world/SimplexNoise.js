// Simplex noise implementation (port of Gustav Larsson's open-source simplex).
// Deterministic, seeded. Used by terrain generator.
export class SimplexNoise {
  constructor(seed = 1) {
    this.perm = new Uint8Array(512);
    this.grad3 = [
      [1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],
      [1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],
      [0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1],
    ];
    const p = new Uint8Array(256);
    let s = seed;
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const j = s % (i + 1);
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  dot(g, x, y, z) { return g[0]*x + g[1]*y + g[2]*z; }

  noise3(xin, yin, zin) {
    const F3 = 1/3, G3 = 1/6;
    const s = (xin + yin + zin) * F3;
    const i = Math.floor(xin + s), j = Math.floor(yin + s), k = Math.floor(zin + s);
    const t = (i + j + k) * G3;
    const X0 = i - t, Y0 = j - t, Z0 = k - t;
    const x0 = xin - X0, y0 = yin - Y0, z0 = zin - Z0;
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1=1;j1=0;k1=0;i2=1;j2=1;k2=0; }
      else if (x0 >= z0) { i1=1;j1=0;k1=0;i2=0;j2=1;k2=0; }
      else { i1=0;j1=0;k1=1;i2=0;j2=1;k2=0; }
    } else {
      if (y0 < z0) { i1=0;j1=0;k1=1;i2=0;j2=1;k2=0; }
      else if (x0 < z0) { i1=0;j1=1;k1=0;i2=0;j2=1;k2=1; }
      else { i1=0;j1=1;k1=0;i2=1;j2=1;k2=0; }
    }
    const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3;
    const x2 = x0 - i2 + 2*G3, y2 = y0 - j2 + 2*G3, z2 = z0 - k2 + 2*G3;
    const x3 = x0 - 1 + 3*G3, y3 = y0 - 1 + 3*G3, z3 = z0 - 1 + 3*G3;
    const ii = i & 255, jj = j & 255, kk = k & 255;
    let n = 0;
    let t0 = 0.5 - x0*x0 - y0*y0 - z0*z0;
    if (t0 >= 0) {
      const g = this.grad3[this.perm[ii + this.perm[jj + this.perm[kk]]] % 12];
      n = t0 * t0 * this.dot(g, x0, y0, z0);
    }
    let t1 = 0.5 - x1*x1 - y1*y1 - z1*z1;
    if (t1 >= 0) {
      const g = this.grad3[this.perm[ii + i1 + this.perm[jj + j1 + this.perm[kk + k1]]] % 12];
      n += t1 * t1 * this.dot(g, x1, y1, z1);
    }
    let t2 = 0.5 - x2*x2 - y2*y2 - z2*z2;
    if (t2 >= 0) {
      const g = this.grad3[this.perm[ii + i2 + this.perm[jj + j2 + this.perm[kk + k2]]] % 12];
      n += t2 * t2 * this.dot(g, x2, y2, z2);
    }
    let t3 = 0.5 - x3*x3 - y3*y3 - z3*z3;
    if (t3 >= 0) {
      const g = this.grad3[this.perm[ii + 1 + this.perm[jj + 1 + this.perm[kk + 1]]] % 12];
      n += t3 * t3 * this.dot(g, x3, y3, z3);
    }
    return 32 * n; // roughly [-1,1]
  }
}

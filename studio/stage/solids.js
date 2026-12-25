/* Quick questions about where things are: what is the first surface along a line? A scene can hold hundreds of thousands of triangles, so they are
   sorted into a tree of boxes once, and each question then looks at a handful of them. */
const times = (a, b, o) => { const e = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) e[c * 4 + r] = a[r] * b[o + c * 4] + a[4 + r] * b[o + c * 4 + 1] + a[8 + r] * b[o + c * 4 + 2] + a[12 + r] * b[o + c * 4 + 3]; return { elements: e } }
export class Solids {
  constructor(meshes) {
    let n = 0; const list = meshes.filter(m => m.geometry?.attributes.position).flatMap(m => m.isInstancedMesh ? Array.from({ length: m.count }, (_, i) => ({ geometry: m.geometry, matrixWorld: times(m.matrixWorld.elements, m.instanceMatrix.array, i * 16) })) : [m]), count = m => (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 | 0
    for (const m of list) n += count(m)
    const T = this.T = new Float32Array(n * 9), mid = new Float32Array(n * 3); let at = 0
    for (const m of list) {
      const p = m.geometry.attributes.position, ix = m.geometry.index, e = m.matrixWorld.elements, c = count(m)
      for (let i = 0; i < c; i++, at++) for (let j = 0; j < 3; j++) { const v = ix ? ix.getX(i * 3 + j) : i * 3 + j, x = p.getX(v), y = p.getY(v), z = p.getZ(v); for (let a = 0; a < 3; a++) { const w = e[a] * x + e[4 + a] * y + e[8 + a] * z + e[12 + a]; T[at * 9 + j * 3 + a] = w; mid[at * 3 + a] += w / 3 } }
    }
    const order = this.order = new Uint32Array(n); for (let i = 0; i < n; i++) order[i] = i
    this.box = []; this.kids = []; this.size = n; if (n) this.grow(0, n, mid)
  }
  grow(from, to, mid) {
    const id = this.kids.length / 2, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], c = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], { T, order } = this
    for (let i = from; i < to; i++) { const t = order[i]; for (let a = 0; a < 3; a++) { const m = mid[t * 3 + a]; if (m < c[a]) c[a] = m; if (m > c[a + 3]) c[a + 3] = m; for (let j = 0; j < 3; j++) { const v = T[t * 9 + j * 3 + a]; if (v < b[a]) b[a] = v; if (v > b[a + 3]) b[a + 3] = v } } }
    this.box.push(...b); this.kids.push(0, 0); const axis = [0, 1, 2].sort((p, q) => (c[q + 3] - c[q]) - (c[p + 3] - c[p]))[0], half = (c[axis] + c[axis + 3]) / 2
    if (to - from <= 6 || !(c[axis + 3] > c[axis])) { this.kids[id * 2] = -from - 1; this.kids[id * 2 + 1] = to; return id }
    let i = from, j = to - 1; while (i <= j) if (mid[order[i] * 3 + axis] < half) i++; else { const s = order[i]; order[i] = order[j]; order[j] = s; j-- }
    if (i === from || i === to) i = (from + to) >> 1
    const l = this.grow(from, i, mid), r = this.grow(i, to, mid); this.kids[id * 2] = l; this.kids[id * 2 + 1] = r; return id
  }
  /** Distance to the first surface from o along d (a unit direction), or Infinity. any: stop at the first one found. */
  cast(o, d, far = Infinity, near = 0, any = false) {
    if (!this.size) return Infinity
    const { T, box, kids, order } = this, inv = [1 / d.x, 1 / d.y, 1 / d.z], p = [o.x, o.y, o.z], stack = [0]; let best = far, found = false
    while (stack.length) {
      const id = stack.pop(), b = id * 6; let lo = near, hi = best
      for (let a = 0; a < 3; a++) { let u = (box[b + a] - p[a]) * inv[a], v = (box[b + a + 3] - p[a]) * inv[a]; if (u > v) [u, v] = [v, u]; if (u > lo) lo = u; if (v < hi) hi = v } // a line lying in a face gives NaN, which changes nothing
      if (lo > hi) continue
      if (kids[id * 2] >= 0) { stack.push(kids[id * 2], kids[id * 2 + 1]); continue }
      for (let i = -kids[id * 2] - 1; i < kids[id * 2 + 1]; i++) {
        const t = order[i] * 9, ax = T[t], ay = T[t + 1], az = T[t + 2], ux = T[t + 3] - ax, uy = T[t + 4] - ay, uz = T[t + 5] - az, vx = T[t + 6] - ax, vy = T[t + 7] - ay, vz = T[t + 8] - az
        const hx = d.y * vz - d.z * vy, hy = d.z * vx - d.x * vz, hz = d.x * vy - d.y * vx, det = ux * hx + uy * hy + uz * hz; if (Math.abs(det) < 1e-12) continue
        const f = 1 / det, sx = p[0] - ax, sy = p[1] - ay, sz = p[2] - az, u = f * (sx * hx + sy * hy + sz * hz); if (u < 0 || u > 1) continue
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = f * (d.x * qx + d.y * qy + d.z * qz); if (v < 0 || u + v > 1) continue
        const l = f * (vx * qx + vy * qy + vz * qz); if (l >= near && l <= best) { best = l; found = true; if (any) return l }
      }
    }
    return found ? best : Infinity
  }
  hit(o, d, far, near = 0) { return this.cast(o, d, far, near, true) < Infinity }
}

export interface Point2 {
  x: number;
  y: number;
}

/** 角点顺序：[topLeft, topRight, bottomRight, bottomLeft] */
export type Quad = [Point2, Point2, Point2, Point2];

const EPS = 1e-9;

/**
 * 单位正方形 (0,0)-(1,1) -> 四边形，返回 3x3 单应矩阵（行主序，9 个数）。
 * 采用 Paul Heckbert 的单位正方形到任意四边形闭式解。
 */
export function quadHomography(quad: Quad): number[] | null {
  const [p0, p1, p2, p3] = quad;
  const x0 = p0.x;
  const y0 = p0.y;
  const x1 = p1.x;
  const y1 = p1.y;
  const x2 = p2.x;
  const y2 = p2.y;
  const x3 = p3.x;
  const y3 = p3.y;

  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(y0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(y1) ||
    !Number.isFinite(x2) ||
    !Number.isFinite(y2) ||
    !Number.isFinite(x3) ||
    !Number.isFinite(y3)
  ) {
    return null;
  }

  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;

  let a: number;
  let b: number;
  let c: number;
  let d: number;
  let e: number;
  let f: number;
  let g: number;
  let h: number;

  if (Math.abs(sx) < EPS && Math.abs(sy) < EPS) {
    // 平行四边形 / 仿射退化情况
    g = 0;
    h = 0;
    a = x1 - x0;
    b = x2 - x1;
    c = x0;
    d = y1 - y0;
    e = y2 - y1;
    f = y0;
  } else {
    const dx1 = x1 - x2;
    const dx2 = x3 - x2;
    const dy1 = y1 - y2;
    const dy2 = y3 - y2;
    const den = dx1 * dy2 - dx2 * dy1;
    if (!Number.isFinite(den) || Math.abs(den) < EPS) {
      return null;
    }
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
    a = x1 - x0 + g * x1;
    b = x3 - x0 + h * x3;
    c = x0;
    d = y1 - y0 + g * y1;
    e = y3 - y0 + h * y3;
    f = y0;
  }

  const det = a * (e - f * h) - b * (d - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(det) || Math.abs(det) < EPS) {
    return null;
  }

  const H = [a, b, c, d, e, f, g, h, 1];
  for (let i = 0; i < 9; i++) {
    if (!Number.isFinite(H[i])) return null;
  }
  return H;
}

/** 用单应矩阵把 (u,v) 投到画布坐标；非有限值或奇异时返回 null。 */
export function projectQuadUv(quad: Quad, u: number, v: number): Point2 | null {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
  const H = quadHomography(quad);
  if (!H) return null;

  const w = H[6] * u + H[7] * v + H[8];
  if (!Number.isFinite(w) || Math.abs(w) < EPS) return null;

  const x = (H[0] * u + H[1] * v + H[2]) / w;
  const y = (H[3] * u + H[4] * v + H[5]) / w;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  return { x, y };
}

/** 画布坐标反投影回单位正方形 (u,v)；奇异或退化时返回 null。 */
export function unprojectQuadPoint(
  quad: Quad,
  x: number,
  y: number
): { u: number; v: number } | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const H = quadHomography(quad);
  if (!H) return null;

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;
  const c00 = h4 * h8 - h5 * h7;
  const c01 = -(h3 * h8 - h5 * h6);
  const c02 = h3 * h7 - h4 * h6;
  const c10 = -(h1 * h8 - h2 * h7);
  const c11 = h0 * h8 - h2 * h6;
  const c12 = -(h0 * h7 - h1 * h6);
  const c20 = h1 * h5 - h2 * h4;
  const c21 = -(h0 * h5 - h2 * h3);
  const c22 = h0 * h4 - h1 * h3;

  const det = h0 * c00 + h1 * c01 + h2 * c02;
  if (!Number.isFinite(det) || Math.abs(det) < EPS) {
    return null;
  }

  const invDet = 1 / det;
  // Adjugate is transpose of cofactor matrix
  const uNum = (c00 * x + c10 * y + c20) * invDet;
  const vNum = (c01 * x + c11 * y + c21) * invDet;
  const wNum = (c02 * x + c12 * y + c22) * invDet;

  if (!Number.isFinite(wNum) || Math.abs(wNum) < EPS) {
    return null;
  }

  const u = uNum / wNum;
  const v = vNum / wNum;
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return null;
  }

  return { u, v };
}

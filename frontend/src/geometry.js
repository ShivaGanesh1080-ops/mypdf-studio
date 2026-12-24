/* ---------- Geometry. "Base" is the unrotated page, top-left origin, in points. "View" is what is seen. ---------- */
export const frame = (p) => {
  const c = p.crop || { x: 0, y: 0, w: p.W, h: p.H },
    R = p.rot,
    W = c.w,
    H = c.h;
  const m = {
    0: [1, 0, 0, 1, 0, 0],
    90: [0, -1, 1, 0, 0, H],
    180: [-1, 0, 0, -1, W, H],
    270: [0, 1, -1, 0, W, 0],
  }[R].slice();
  m[4] += c.x;
  m[5] += c.y;
  return { m, R, w: R % 180 ? H : W, h: R % 180 ? W : H };
};
export const ap = (m, u, v) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]];
export const inv = (m) => {
  const d = m[0] * m[3] - m[1] * m[2];
  return [
    m[3] / d,
    -m[1] / d,
    -m[2] / d,
    m[0] / d,
    (m[2] * m[5] - m[3] * m[4]) / d,
    (m[1] * m[4] - m[0] * m[5]) / d,
  ];
};
export const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};

export const numText = (n, i, tot) => {
  const k = i + n.start;
  return n.fmt === 'bates'
    ? (n.prefix || '') + String(k).padStart(6, '0')
    : n.fmt === 'of'
      ? `Page ${k} of ${tot + n.start - 1}`
      : String(k);
};

export const numPos = (n, f) => {
  const [v, h] = n.pos.split('-');
  return { a: h, x: h === 'left' ? 34 : h === 'right' ? f.w - 34 : f.w / 2, y: v === 'top' ? 32 : f.h - 24 };
};

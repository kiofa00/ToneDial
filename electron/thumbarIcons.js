const { nativeImage } = require('electron');

const SIZE = 32;

function createCanvas(size = SIZE) {
  // BGRA buffer for Electron nativeImage.createFromBitmap on Windows
  return Buffer.alloc(size * size * 4, 0);
}

function blendPixel(buf, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size || a <= 0) return;
  const idx = (y * size + x) * 4;
  const srcA = Math.min(1, Math.max(0, a));
  const dstB = buf[idx] / 255;
  const dstG = buf[idx + 1] / 255;
  const dstR = buf[idx + 2] / 255;
  const dstA = buf[idx + 3] / 255;

  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;

  const outR = ((r / 255) * srcA + dstR * dstA * (1 - srcA)) / outA;
  const outG = ((g / 255) * srcA + dstG * dstA * (1 - srcA)) / outA;
  const outB = ((b / 255) * srcA + dstB * dstA * (1 - srcA)) / outA;

  buf[idx] = Math.round(outB * 255);
  buf[idx + 1] = Math.round(outG * 255);
  buf[idx + 2] = Math.round(outR * 255);
  buf[idx + 3] = Math.round(outA * 255);
}

function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
  const s1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const s2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const s3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = s1 < 0 || s2 < 0 || s3 < 0;
  const hasPos = s1 > 0 || s2 > 0 || s3 > 0;
  return !(hasNeg && hasPos);
}

function pointInRoundedRect(px, py, x, y, w, h, r) {
  if (px < x || px > x + w || py < y || py > y + h) return false;
  const rx = Math.min(r, w / 2);
  const ry = Math.min(r, h / 2);
  if (px < x + rx && py < y + ry) {
    return (px - (x + rx)) ** 2 + (py - (y + ry)) ** 2 <= rx * ry;
  }
  if (px > x + w - rx && py < y + ry) {
    return (px - (x + w - rx)) ** 2 + (py - (y + ry)) ** 2 <= rx * ry;
  }
  if (px < x + rx && py > y + h - ry) {
    return (px - (x + rx)) ** 2 + (py - (y + h - ry)) ** 2 <= rx * ry;
  }
  if (px > x + w - rx && py > y + h - ry) {
    return (px - (x + w - rx)) ** 2 + (py - (y + h - ry)) ** 2 <= rx * ry;
  }
  return true;
}

function renderSupersampledShape(containsFn) {
  const buf = createCanvas(SIZE);
  const sub = 4;
  const total = sub * sub;

  // First pass: soft dark edge halo so white glyph reads cleanly on both dark & light Windows taskbars
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let edgeHits = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const px = x + (sx + 0.5) / sub;
          const py = y + (sy + 0.5) / sub;
          if (
            containsFn(px - 1, py) ||
            containsFn(px + 1, py) ||
            containsFn(px, py - 1) ||
            containsFn(px, py + 1)
          ) {
            edgeHits++;
          }
        }
      }
      if (edgeHits > 0) {
        blendPixel(buf, SIZE, x, y, 12, 16, 28, (edgeHits / total) * 0.45);
      }
    }
  }

  // Second pass: crisp white foreground glyph
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let hits = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const px = x + (sx + 0.5) / sub;
          const py = y + (sy + 0.5) / sub;
          if (containsFn(px, py)) hits++;
        }
      }
      if (hits > 0) {
        blendPixel(buf, SIZE, x, y, 255, 255, 255, hits / total);
      }
    }
  }

  return nativeImage.createFromBitmap(buf, { width: SIZE, height: SIZE });
}

let cachedIcons = null;

function getThumbarIcons() {
  if (cachedIcons) return cachedIcons;

  const play = renderSupersampledShape((px, py) =>
    pointInTri(px, py, 10, 6.5, 25, 16, 10, 25.5)
  );

  const pause = renderSupersampledShape(
    (px, py) =>
      pointInRoundedRect(px, py, 8.5, 7, 5, 18, 1.5) ||
      pointInRoundedRect(px, py, 18.5, 7, 5, 18, 1.5)
  );

  const prev = renderSupersampledShape(
    (px, py) =>
      pointInRoundedRect(px, py, 7, 7.5, 3.2, 17, 1.2) ||
      pointInTri(px, py, 24.5, 7.5, 11.5, 16, 24.5, 24.5)
  );

  const next = renderSupersampledShape(
    (px, py) =>
      pointInTri(px, py, 7.5, 7.5, 20.5, 16, 7.5, 24.5) ||
      pointInRoundedRect(px, py, 21.8, 7.5, 3.2, 17, 1.2)
  );

  cachedIcons = { play, pause, prev, next };
  return cachedIcons;
}

module.exports = { getThumbarIcons };

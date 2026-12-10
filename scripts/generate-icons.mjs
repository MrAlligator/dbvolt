import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

// Precompute CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mixColor(c1, c2, t) {
  const k = clamp01(t);
  return [
    lerp(c1[0], c2[0], k),
    lerp(c1[1], c2[1], k),
    lerp(c1[2], c2[2], k),
  ];
}

function mix3(c1, c2, c3, t, mid = 0.5) {
  const k = clamp01(t);
  if (k <= mid) {
    return mixColor(c1, c2, k / mid);
  }
  return mixColor(c2, c3, (k - mid) / (1 - mid));
}

// Signed distance to rounded box centered at (cx, cy) with half-extents (hx, hy) and radius r
function sdRoundedBox(px, py, cx, cy, hx, hy, r) {
  const qx = Math.abs(px - cx) - hx + r;
  const qy = Math.abs(py - cy) - hy + r;
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - r;
}

// Signed distance to 2D polygon (negative inside, positive outside)
const BOLT_PTS = [
  [336, 132],
  [234, 278],
  [298, 278],
  [266, 416],
  [392, 250],
  [324, 250],
];

function sdPolygon(px, py, pts) {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];

    const ex = xj - xi;
    const ey = yj - yi;
    const wx = px - xi;
    const wy = py - yi;
    const len2 = ex * ex + ey * ey;
    const b = clamp01((wx * ex + wy * ey) / len2);
    const dx = wx - ex * b;
    const dy = wy - ey * b;
    d = Math.min(d, dx * dx + dy * dy);

    const cond1 = yi > py;
    const cond2 = yj > py;
    if (cond1 !== cond2 && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return (inside ? -1 : 1) * Math.sqrt(d);
}

// Check if (x, y) in 512-space lies inside a cylinder tier with elliptical top/bottom curves
function inCylinderBand(x, y, cx, rx, ry, yTop, yBottom, cutTopCurve) {
  if (Math.abs(x - cx) > rx) return false;
  const normX = (x - cx) / rx;
  const curve = ry * Math.sqrt(Math.max(0, 1 - normX * normX));
  const bottomLimit = yBottom + curve;
  const topLimit = cutTopCurve ? yTop + curve : yTop;
  return y >= topLimit && y <= bottomLimit;
}

function inEllipse(x, y, cx, cy, rx, ry) {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return dx * dx + dy * dy <= 1;
}

// Sample a single point in 512x512 virtual canvas -> [r, g, b, a] in 0..255
function sampleCanvas(x, y) {
  const dBox = sdRoundedBox(x, y, 256, 256, 242, 242, 110);
  if (dBox > 0) {
    return [0, 0, 0, 0];
  }

  // Background gradient (#131c36 -> #19173d -> #0b1020)
  const bgT = ((x - 48) * 0.5 + (y - 36) * 0.5) / 430;
  let rgb = mix3([19, 28, 54], [25, 23, 61], [11, 16, 32], bgT, 0.52);

  // Subtle rim border (6px inner stroke)
  if (dBox > -7.5) {
    const rimColor = mix3([56, 189, 248], [99, 102, 241], [245, 158, 11], bgT, 0.5);
    const rimAlpha = dBox > -6 ? 0.45 : 0.2;
    rgb = mixColor(rgb, rimColor, rimAlpha);
  }

  // Database stack (cx=238, rx=126, ry=35)
  const cx = 238;
  const rx = 126;
  const ry = 35;
  const bodyT = ((x - 110) * 0.45 + (y - 160) * 0.55) / 245;
  const bodyColor = mix3([56, 189, 248], [99, 102, 241], [67, 56, 202], bodyT, 0.5);

  if (inCylinderBand(x, y, cx, rx, ry, 316, 366, true)) {
    rgb = mixColor(rgb, bodyColor, 0.88);
  }
  if (inCylinderBand(x, y, cx, rx, ry, 232, 282, true)) {
    rgb = mixColor(rgb, bodyColor, 0.95);
  }
  if (inCylinderBand(x, y, cx, rx, ry, 152, 198, false)) {
    rgb = bodyColor;
  }
  if (inEllipse(x, y, cx, 152, rx, 36)) {
    const topT = ((x - 110) * 0.75 + (y - 120) * 0.25) / 256;
    rgb = mix3([103, 232, 249], [56, 189, 248], [99, 102, 241], topT, 0.55);
  }

  // Tier status LEDs
  const leds = [
    [154, 204, 1.0],
    [154, 288, 0.9],
    [154, 372, 0.8],
  ];
  for (const [lx, ly, la] of leds) {
    if (Math.hypot(x - lx, y - ly) <= 8.5) {
      rgb = mixColor(rgb, [224, 242, 254], la);
    }
  }

  // Lightning bolt with 14px dark halo cutout so it reads crisply even at 16x16
  const dBolt = sdPolygon(x, y, BOLT_PTS);
  if (dBolt <= 0) {
    const boltT = ((x - 250) * 0.25 + (y - 132) * 0.75) / 270;
    rgb = mix3([254, 240, 138], [250, 204, 21], [249, 115, 22], boltT, 0.45);
  } else if (dBolt <= 14) {
    rgb = [15, 20, 41];
  }

  return [rgb[0], rgb[1], rgb[2], 255];
}

function renderHighRes512() {
  const size = 512;
  const ss = 2; // 2x2 supersampling at 512x512 (equivalent to 1024x1024 raster)
  const buf = Buffer.alloc(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const vx = px + (sx + 0.5) / ss;
          const vy = py + (sy + 0.5) / ss;
          const [sr, sg, sb, sa] = sampleCanvas(vx, vy);
          const alphaNorm = sa / 255;
          r += sr * alphaNorm;
          g += sg * alphaNorm;
          b += sb * alphaNorm;
          a += sa;
        }
      }
      const samples = ss * ss;
      const avgA = a / samples;
      const idx = (py * size + px) * 4;
      if (avgA > 0) {
        const weight = avgA / 255;
        buf[idx] = Math.round(clamp01(r / samples / weight / 255) * 255);
        buf[idx + 1] = Math.round(clamp01(g / samples / weight / 255) * 255);
        buf[idx + 2] = Math.round(clamp01(b / samples / weight / 255) * 255);
        buf[idx + 3] = Math.round(avgA);
      }
    }
  }
  return buf;
}

// Area-averaging box downsampler from 512x512 -> target size (exact power-of-two or fractional box filter)
function downsample512(src512, targetSize) {
  if (targetSize === 512) return Buffer.from(src512);
  const dst = Buffer.alloc(targetSize * targetSize * 4);
  const scale = 512 / targetSize;

  for (let dy = 0; dy < targetSize; dy++) {
    const sy0 = dy * scale;
    const sy1 = (dy + 1) * scale;
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(512, Math.ceil(sy1));

    for (let dx = 0; dx < targetSize; dx++) {
      const sx0 = dx * scale;
      const sx1 = (dx + 1) * scale;
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(512, Math.ceil(sx1));

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let totalArea = 0;

      for (let sy = iy0; sy < iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        for (let sx = ix0; sx < ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          const area = wx * wy;
          const sIdx = (sy * 512 + sx) * 4;
          const sa = src512[sIdx + 3] / 255;
          r += src512[sIdx] * sa * area;
          g += src512[sIdx + 1] * sa * area;
          b += src512[sIdx + 2] * sa * area;
          a += src512[sIdx + 3] * area;
          totalArea += area;
        }
      }

      const dIdx = (dy * targetSize + dx) * 4;
      const avgA = a / totalArea;
      if (avgA > 0) {
        const alphaNorm = avgA / 255;
        dst[dIdx] = Math.round(clamp01(r / totalArea / alphaNorm / 255) * 255);
        dst[dIdx + 1] = Math.round(clamp01(g / totalArea / alphaNorm / 255) * 255);
        dst[dIdx + 2] = Math.round(clamp01(b / totalArea / alphaNorm / 255) * 255);
        dst[dIdx + 3] = Math.round(avgA);
      }
    }
  }
  return dst;
}

// Encode canonical Win32 32-bpp BGRA BITMAPINFOHEADER DIB + DWORD-aligned 1-bit AND mask
function encodeRgbaDibForIco(size, rgba) {
  const header = Buffer.alloc(40);
  const xorSize = size * size * 4;
  const andRowStride = Math.ceil(size / 32) * 4;
  const andSize = andRowStride * size;

  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (doubled for XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

  const xorBuf = Buffer.alloc(xorSize);
  const andBuf = Buffer.alloc(andSize);

  // ICO DIB rows are stored bottom-up (y = size - 1 down to 0)
  for (let dstRow = 0; dstRow < size; dstRow++) {
    const srcY = size - 1 - dstRow;
    const xorRowOffset = dstRow * size * 4;
    const andRowOffset = dstRow * andRowStride;

    for (let x = 0; x < size; x++) {
      const srcIdx = (srcY * size + x) * 4;
      const r = rgba[srcIdx];
      const g = rgba[srcIdx + 1];
      const b = rgba[srcIdx + 2];
      const a = rgba[srcIdx + 3];

      const dstIdx = xorRowOffset + x * 4;
      xorBuf[dstIdx] = b;
      xorBuf[dstIdx + 1] = g;
      xorBuf[dstIdx + 2] = r;
      xorBuf[dstIdx + 3] = a;

      if (a === 0) {
        andBuf[andRowOffset + (x >> 3)] |= 1 << (7 - (x & 7));
      }
    }
  }

  return Buffer.concat([header, xorBuf, andBuf]);
}

function buildMultiFrameIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: 1 = ICO
  header.writeUInt16LE(frames.length, 4);

  const dirSize = frames.length * 16;
  const entries = Buffer.alloc(dirSize);
  let dataOffset = 6 + dirSize;

  frames.forEach((frame, idx) => {
    const off = idx * 16;
    entries[off] = frame.size >= 256 ? 0 : frame.size;
    entries[off + 1] = frame.size >= 256 ? 0 : frame.size;
    entries[off + 2] = 0; // Color palette
    entries[off + 3] = 0; // Reserved
    entries.writeUInt16LE(1, off + 4); // Color planes
    entries.writeUInt16LE(32, off + 6); // 32 bpp BGRA
    entries.writeUInt32LE(frame.data.length, off + 8);
    entries.writeUInt32LE(dataOffset, off + 12);
    dataOffset += frame.data.length;
  });

  return Buffer.concat([header, entries, ...frames.map((f) => f.data)]);
}

const rgba512 = renderHighRes512();
const png512 = encodeRgbaPng(512, 512, rgba512);

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoFrames = icoSizes.map((size) => {
  const scaled = downsample512(rgba512, size);
  return {
    size,
    data: size < 256 ? encodeRgbaDibForIco(size, scaled) : encodeRgbaPng(size, size, scaled),
  };
});
const icoBuf = buildMultiFrameIco(icoFrames);

for (const dirName of ['resources', 'build']) {
  const targetDir = join(ROOT, dirName);
  mkdirSync(targetDir, { recursive: true });
  writeFileSync(join(targetDir, 'icon.png'), png512);
  writeFileSync(join(targetDir, 'icon.ico'), icoBuf);
}

console.log(
  `Generated DBVolt icons: icon.png (${png512.length} bytes), icon.ico (${icoBuf.length} bytes, sizes: ${icoSizes.join(', ')})`
);

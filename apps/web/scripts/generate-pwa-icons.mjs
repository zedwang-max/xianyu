import { Buffer } from "node:buffer";
import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const outputDirectory = resolve(scriptDirectory, "../public/icons");

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  const result = Buffer.alloc(4);
  result.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return result;
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, name, data, crc32(Buffer.concat([name, data]))]);
}

function createIcon(size) {
  const rows = [];
  const safeInset = Math.round(size * 0.19);
  const stroke = Math.max(4, Math.round(size * 0.045));
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x += 1) {
      const offset = 1 + x * 4;
      let color = [24, 33, 27, 255];
      const insideCard =
        x >= safeInset && x < size - safeInset && y >= safeInset && y < size - safeInset;
      if (insideCard) color = [214, 240, 220, 255];
      const markLeft = safeInset + Math.round(size * 0.14);
      const markRight = size - safeInset - Math.round(size * 0.14);
      const markTop = safeInset + Math.round(size * 0.17);
      const onStroke =
        insideCard &&
        ((Math.abs(x - markLeft) < stroke && y >= markTop && y <= markRight) ||
          (Math.abs(y - markRight) < stroke && x >= markLeft && x <= markRight) ||
          (Math.abs(x - y) < stroke && x >= markLeft && x <= markRight));
      if (onStroke) color = [43, 138, 87, 255];
      row.set(color, offset);
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

await mkdir(outputDirectory, { recursive: true });
await Promise.all(
  [192, 512].map((size) =>
    writeFile(resolve(outputDirectory, `pwa-${size}.png`), createIcon(size)),
  ),
);

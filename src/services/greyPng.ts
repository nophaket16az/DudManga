import { unzlibSync } from 'fflate';

const HEADER_END = 8;
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

/** The brightness of each point of a PNG picture, row by row. */
export function readGreyPng(file: Uint8Array): { width: number; height: number; grey: Uint8Array } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let width = 0;
  let height = 0;
  let bytesPerValue = 1;
  let channels = 0;
  const parts: Uint8Array[] = [];
  for (let at = HEADER_END; at + 8 <= file.length; ) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const start = at + 8;
    if (name === 'IHDR') {
      width = view.getUint32(start);
      height = view.getUint32(start + 4);
      bytesPerValue = file[start + 8] / 8;
      channels = CHANNELS[file[start + 9]] ?? 0;
      const interlaced = file[start + 12] !== 0;
      if (interlaced || (bytesPerValue !== 1 && bytesPerValue !== 2)) channels = 0;
    } else if (name === 'IDAT') {
      parts.push(file.subarray(start, start + length));
    }
    at = start + length + 4;
  }
  if (!channels || !width || !height) throw new Error('Unsupported PNG');

  const packed = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let filled = 0;
  for (const part of parts) {
    packed.set(part, filled);
    filled += part.length;
  }
  const pointSize = channels * bytesPerValue;
  const rowSize = width * pointSize;
  const data = unzlibSync(packed);
  const grey = new Uint8Array(width * height);
  const hasColor = channels >= 3;

  // Each row starts with how it was predicted from the point to the left and the row above.
  for (let y = 0; y < height; y++) {
    const row = y * (rowSize + 1) + 1;
    const above = row - rowSize - 1;
    const filter = data[row - 1];
    for (let i = 0; i < rowSize; i++) {
      const left = i >= pointSize ? data[row + i - pointSize] : 0;
      const up = y > 0 ? data[above + i] : 0;
      if (filter === 1) data[row + i] += left;
      else if (filter === 2) data[row + i] += up;
      else if (filter === 3) data[row + i] += (left + up) >> 1;
      else if (filter === 4) {
        const corner = y > 0 && i >= pointSize ? data[above + i - pointSize] : 0;
        const byLeft = Math.abs(up - corner);
        const byUp = Math.abs(left - corner);
        const byCorner = Math.abs(left + up - 2 * corner);
        data[row + i] += byLeft <= byUp && byLeft <= byCorner ? left : byUp <= byCorner ? up : corner;
      }
    }
    for (let x = 0; x < width; x++) {
      const point = row + x * pointSize;
      grey[y * width + x] = hasColor
        ? (data[point] * 77 + data[point + bytesPerValue] * 150 + data[point + 2 * bytesPerValue] * 29) >> 8
        : data[point];
    }
  }
  return { width, height, grey };
}

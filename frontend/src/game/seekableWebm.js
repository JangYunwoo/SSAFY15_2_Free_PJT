// MediaRecorder writes a live WebM stream without the final Duration element.
// Add it to Segment Info so local video players can show and seek the timeline.
const SEGMENT_ID = 0x18538067;
const INFO_ID = 0x1549a966;
const DURATION_ID = 0x4489;
const HEADER_BYTES = 64 * 1024;

function readVint(bytes, offset, isSize = false) {
  const first = bytes[offset];
  if (!first) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > (isSize ? 8 : 4) || offset + length > bytes.length) return null;
  let value = BigInt(isSize ? first & ((0x80 >> (length - 1)) - 1) : first);
  for (let i = 1; i < length; i++) value = (value << 8n) | BigInt(bytes[offset + i]);
  const unknown = isSize && value === (1n << BigInt(7 * length)) - 1n;
  return { length, value: unknown ? null : value };
}

function readElement(bytes, offset) {
  const id = readVint(bytes, offset);
  if (!id) return null;
  const size = readVint(bytes, offset + id.length, true);
  if (!size) return null;
  const dataStart = offset + id.length + size.length;
  return {
    id: Number(id.value),
    size: size.value,
    sizeOffset: offset + id.length,
    sizeLength: size.length,
    dataStart,
    end: size.value === null ? null : dataStart + Number(size.value),
  };
}

function encodeSize(size, length) {
  const value = BigInt(size);
  while (length <= 8 && value >= (1n << BigInt(7 * length)) - 1n) length++;
  if (length > 8) return null;
  const bytes = new Uint8Array(length);
  let encoded = value | (1n << BigInt(7 * length));
  for (let i = length - 1; i >= 0; i--) {
    bytes[i] = Number(encoded & 0xffn);
    encoded >>= 8n;
  }
  return bytes;
}

function findInfo(bytes) {
  const header = readElement(bytes, 0);
  if (!header || header.id !== 0x1a45dfa3 || header.end === null) return null;
  const segment = readElement(bytes, header.end);
  if (!segment || segment.id !== SEGMENT_ID || segment.size !== null) return null;
  for (let offset = segment.dataStart; offset < bytes.length;) {
    const element = readElement(bytes, offset);
    if (!element || element.end === null || element.end > bytes.length) return null;
    if (element.id === INFO_ID) return element;
    offset = element.end;
  }
  return null;
}

function hasDuration(bytes, info) {
  for (let offset = info.dataStart; offset < info.end;) {
    const element = readElement(bytes, offset);
    if (!element || element.end === null || element.end > info.end) return true;
    if (element.id === DURATION_ID) return true;
    offset = element.end;
  }
  return false;
}

export async function makeSeekableWebm(blob, durationMs) {
  if (!blob.type.startsWith('video/webm') || !Number.isFinite(durationMs) || durationMs <= 0) return blob;
  const bytes = new Uint8Array(await blob.slice(0, HEADER_BYTES).arrayBuffer());
  const info = findInfo(bytes);
  if (!info || hasDuration(bytes, info)) return blob;

  const duration = new Uint8Array(11);
  duration.set([0x44, 0x89, 0x88]);
  // Chrome's WebM TimecodeScale is 1 ms per tick.
  new DataView(duration.buffer).setFloat64(3, durationMs);
  const size = encodeSize(info.size + 11n, info.sizeLength);
  if (!size) return blob;
  return new Blob([
    blob.slice(0, info.sizeOffset), size,
    blob.slice(info.dataStart, info.end), duration,
    blob.slice(info.end),
  ], { type: blob.type });
}

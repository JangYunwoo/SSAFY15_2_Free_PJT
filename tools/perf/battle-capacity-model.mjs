import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MAX_ROOMS = 16;
export const SAFE_BUDGET = 2190;

// Rounded-up maximum room traffic measured on production, 2026-10-31.
export const SHAPE_WEIGHTS = Object.freeze({
  '1v1': 54,
  '1v2': 96,
  '1v3': 145,
  '2v2': 140,
  '1v4': 192,
  '2v3': 184,
  '1v5': 258,
  '2v4': 243,
  '3v3': 238,
  '1v6': 326,
  '2v5': 307,
  '3v4': 303,
  '1v7': 406,
  '2v6': 383,
  '3v5': 371,
  '4v4': 361,
});

export const WORST_WEIGHTS_BY_PLAYERS = Object.freeze({
  2: 54,
  3: 96,
  4: 145,
  5: 192,
  6: 258,
  7: 326,
  8: 406,
});

export function parseMix(value) {
  if (!value || !String(value).trim()) return {};
  const mix = {};
  for (const token of String(value).split(',')) {
    const match = token.trim().match(/^(\d+)v(\d+)=(\d+)$/);
    if (!match) throw new Error(`invalid mix token: ${token}`);
    const left = Number(match[1]);
    const right = Number(match[2]);
    const count = Number(match[3]);
    const shape = `${left}v${right}`;
    if (left > right || left < 1 || left + right > 8 || !(shape in SHAPE_WEIGHTS)) {
      throw new Error(`unsupported canonical shape: ${shape}`);
    }
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_ROOMS) {
      throw new Error(`invalid room count: ${count}`);
    }
    mix[shape] = (mix[shape] ?? 0) + count;
  }
  return mix;
}

export function evaluateMix(mix, { systemCpuPct = 0, draining = false } = {}) {
  let rooms = 0;
  let score = 0;
  for (const [shape, count] of Object.entries(mix)) {
    if (!(shape in SHAPE_WEIGHTS)) throw new Error(`unsupported shape: ${shape}`);
    if (!Number.isSafeInteger(count) || count < 0) throw new Error(`invalid count for ${shape}`);
    rooms += count;
    score += SHAPE_WEIGHTS[shape] * count;
  }
  const roomSlots = Math.max(0, MAX_ROOMS - rooms);
  const scoreHeadroom = Math.max(0, SAFE_BUDGET - score);
  const hostBusy = draining || systemCpuPct >= 80;
  const allowed = !hostBusy && rooms <= MAX_ROOMS && score <= SAFE_BUDGET;
  return {
    allowed,
    status: allowed ? 'ALLOW' : 'WAIT',
    rooms,
    score,
    roomSlots,
    scoreHeadroom,
    reason: hostBusy ? 'HOST_BUSY' : rooms > MAX_ROOMS ? 'ROOM_LIMIT' : score > SAFE_BUDGET ? 'SAFE_BUDGET' : 'OK',
    message: allowed
      ? '입장할 수 있어요.'
      : '현재 안정 경기 슬롯을 모두 사용 중이에요. 경기가 끝난 뒤 다시 확인해 주세요.',
  };
}

export function maxAdditionalRooms(mix, shape) {
  if (!(shape in SHAPE_WEIGHTS)) throw new Error(`unsupported shape: ${shape}`);
  const current = evaluateMix(mix);
  if (!current.allowed) return 0;
  return Math.max(0, Math.min(
    current.roomSlots,
    Math.floor(current.scoreHeadroom / SHAPE_WEIGHTS[shape]),
  ));
}

export function smallLargeMatrix(smallShape, largeShape) {
  if (!(smallShape in SHAPE_WEIGHTS)) throw new Error(`unsupported shape: ${smallShape}`);
  if (!(largeShape in SHAPE_WEIGHTS)) throw new Error(`unsupported shape: ${largeShape}`);
  return Array.from({ length: MAX_ROOMS + 1 }, (_, smallRooms) => ({
    smallRooms,
    largeRooms: maxAdditionalRooms(smallRooms ? { [smallShape]: smallRooms } : {}, largeShape),
  }));
}

export function occupancyCombinationCount() {
  // Seven player-count buckets, total rooms <= 16: C(16 + 7, 7).
  return 245157;
}

export function exactShapeCombinationCount() {
  // Sixteen team shapes, total rooms <= 16: C(16 + 16, 16).
  return 601080390;
}

export function* occupancyCombinations() {
  const counts = Array(7).fill(0);
  function* visit(index, remaining) {
    if (index === counts.length) {
      const rooms = counts.reduce((sum, count) => sum + count, 0);
      const score = counts.reduce((sum, count, offset) => sum + count * WORST_WEIGHTS_BY_PLAYERS[offset + 2], 0);
      yield { counts: [...counts], rooms, score, allowed: score <= SAFE_BUDGET };
      return;
    }
    for (let count = 0; count <= remaining; count++) {
      counts[index] = count;
      yield* visit(index + 1, remaining - count);
    }
  }
  yield* visit(0, MAX_ROOMS);
}

export function writeOccupancyCsv(path) {
  const fd = fs.openSync(path, 'wx');
  try {
    fs.writeSync(fd, 'rooms2,rooms3,rooms4,rooms5,rooms6,rooms7,rooms8,totalRooms,score,status\n');
    for (const row of occupancyCombinations()) {
      fs.writeSync(fd, `${row.counts.join(',')},${row.rooms},${row.score},${row.allowed ? 'ALLOW' : 'WAIT'}\n`);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function cliArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 2) result[argv[index]] = argv[index + 1];
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = cliArgs(process.argv.slice(2));
  if (args['--enumerate']) {
    writeOccupancyCsv(args['--enumerate']);
    console.log(JSON.stringify({ rows: occupancyCombinationCount(), out: args['--enumerate'] }));
  } else if (args['--matrix']) {
    const [smallShape, largeShape] = args['--matrix'].split(',');
    console.log(JSON.stringify({ smallShape, largeShape, rows: smallLargeMatrix(smallShape, largeShape) }, null, 2));
  } else {
    const mix = parseMix(args['--mix'] ?? '');
    const result = evaluateMix(mix, {
      systemCpuPct: Number(args['--system-cpu'] ?? 0),
      draining: args['--draining'] === 'true',
    });
    if (args['--next']) result.maxAdditional = maxAdditionalRooms(mix, args['--next']);
    result.exactShapeCombinations = exactShapeCombinationCount();
    result.conservativeOccupancyCombinations = occupancyCombinationCount();
    console.log(JSON.stringify(result, null, 2));
  }
}

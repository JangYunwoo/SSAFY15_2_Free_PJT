// 레이싱 리그 3b 실제 맵 기준 기록 표 → shared/racing-tracks/refs.json (scripts/racing-tracks.mjs 가 번들해서 실행).
//   티어마다 그 티어 실제 맵(maps.json) 전부: 길이 · 기준 랩타임(티어 기본 차, 스탯 40씩) · 구간 8개 · 맵 checksum.
//   4a 서버가 시드 풀(shared/racing-seed-pool)과 같은 방식으로 결과를 검증한다.
//   CHECK=1  다시 계산해 저장된 표와 같은지 (다르면 exit 1)
import { readFileSync, writeFileSync } from 'node:fs';
import { findTier, TIERS, type TierId } from 'racing/tiers';
import { hashString } from 'racing/world/TrackGenerator';
import { referenceFor, SECTORS, type Reference } from './reference';
import { layoutForId, readMaps } from './trackFiles';

declare const TRACKS_DIR: string;
type Row = Reference & { km: number };

const maps = readMaps();
const tiers: Record<string, Record<string, Row>> = {};
const summary: Record<string, unknown>[] = [];
for (const tier of TIERS) {
  tiers[tier.id] = {};
  for (const id of maps.tiers[tier.id] ?? []) {
    const layout = layoutForId(id);
    let len = 0;
    const p = layout.points;
    for (let i = 0; i < p.length; i++) len += Math.hypot(p[i][0] - p[(i + 1) % p.length][0], p[i][1] - p[(i + 1) % p.length][1]);
    const ref = referenceFor(layout, tier.id as TierId);
    tiers[tier.id][id] = { km: Math.round(len / 10) / 100, ...ref };
    summary.push({ tier: findTier(tier.id).name, map: id, km: tiers[tier.id][id].km, refLap: ref.refLap });
  }
}
const body = { sectors: SECTORS, tiers };
const table = { ...body, checksum: hashString(JSON.stringify(body)) };
const file = `${TRACKS_DIR}/refs.json`;
if (process.env.CHECK) {
  // 내용 비교 (줄바꿈 CRLF 변환과 상관없게)
  const same = JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))) === JSON.stringify(table);
  console.log(JSON.stringify({ checksum: table.checksum, same }));
  if (!same) process.exit(1);
} else {
  writeFileSync(file, `${JSON.stringify(table)}\n`);
  console.table(summary);
}

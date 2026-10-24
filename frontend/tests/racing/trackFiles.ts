// Node 스크립트용 실제 맵 읽기 (브라우저는 world/tracks/index.ts 의 lazy import): F1 서킷 csv · 서울 코스 json (3b).
import { readFileSync } from 'node:fs';
import { CIRCUIT_FILES } from '../../src/racing/world/tracks/circuits';
import { seoulLayout, type RacingMaps, type SeoulCourse } from '../../src/racing/world/tracks/seoul';
import { applyCircuitSpecifics, parseTumCsv, type TrackLayout } from 'racing/world/TrackLayout';

declare const DATA_DIR: string;
declare const TRACKS_DIR: string;

export function readMaps(): RacingMaps {
  return JSON.parse(readFileSync(`${TRACKS_DIR}/maps.json`, 'utf8')) as RacingMaps;
}

/** `seoul-namsan` → 서울 코스, `monza` 등 → F1 서킷 csv. */
export function layoutForId(id: string): TrackLayout {
  if (id.startsWith('seoul-')) return seoulLayout(JSON.parse(readFileSync(`${TRACKS_DIR}/${id}.json`, 'utf8')) as SeoulCourse);
  const file = CIRCUIT_FILES[id];
  if (!file) throw new Error(`unknown track ${id}`);
  const layout = parseTumCsv(id, file, readFileSync(`${DATA_DIR}/${file}.csv`, 'utf8'));
  applyCircuitSpecifics(layout);
  return layout;
}

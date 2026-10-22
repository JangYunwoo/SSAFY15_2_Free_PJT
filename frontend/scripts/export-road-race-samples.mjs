// ============================================================
//  도로 레이스 코스 중심선을 서버용 JSON 으로 (같이 달리기 방: 서버가 체크포인트 · 순위 · 완주를 판정)
//  실행: node scripts/export-road-race-samples.mjs   → ../shared/road-race-samples.json
//  서버(RoadRoomCourse)는 지도 길찾기를 다시 하지 않고 이 점만 쓴다. tests/roadRoom.test.js 가 이 파일 = 지금 코스 기하인지 검사
// ============================================================
import fs from 'node:fs';
import { SeoulMap } from '../src/game/seoulMap.js';
import { roadRaceSamples } from '../src/game/roadRoomSamples.js';

const out = new URL('../../shared/road-race-samples.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify(roadRaceSamples(new SeoulMap())) + '\n');
console.log('wrote', out.pathname);

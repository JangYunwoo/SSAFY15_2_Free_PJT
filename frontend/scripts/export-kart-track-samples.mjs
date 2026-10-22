// ============================================================
//  카트 트랙 중심선 샘플을 서버용 JSON 으로 (18단계 실시간 멀티 레이스: 서버가 checkpoint·lap·순위를 판정)
//  실행: node scripts/export-kart-track-samples.mjs   → ../shared/kart-track-samples.json
//  서버(KartRoomTracks)는 Catmull-Rom 곡선을 다시 만들지 않고 이 점만 쓴다. tests/kartMulti.test.js 가 이 파일 = 지금 트랙 기하인지 검사
// ============================================================
import fs from 'node:fs';
import { trackSamples } from '../src/game/minigames/kartMulti.js';

const out = new URL('../../shared/kart-track-samples.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify(trackSamples()) + '\n');
console.log('wrote', out.pathname);

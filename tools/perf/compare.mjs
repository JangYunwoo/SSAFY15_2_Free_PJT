#!/usr/bin/env node
// 부하 테스트 결과 JSON(before-N · server-N · after-N)을 마크다운 표로 비교한다.
//   node tools/perf/compare.mjs <결과 디렉터리> 10 30 50
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, ...sizes] = process.argv.slice(2);
const load = (label) => JSON.parse(readFileSync(join(dir, `${label}.json`), 'utf8'));
const ep = (d, k, f) => d.endpoints[k]?.[f] ?? '-';
const rows = [
  ['처리량 (req/s)', (d) => d.throughputRps],
  ['오류율 (5xx·네트워크, %)', (d) => d.errorRate],
  ['job.get p95 (ms)', (d) => ep(d, 'job.get', 'p95')],
  ['job.get 호출 수', (d) => ep(d, 'job.get', 'count')],
  ['작업당 상태 조회 (평균)', (d) => d.jobs.pollsPerJobAvg],
  ['job.create p95 (ms)', (d) => ep(d, 'job.create', 'p95')],
  ['me.assets p95 (ms)', (d) => ep(d, 'me.assets', 'p95')],
  ['world.activeVehicle p95 (ms)', (d) => ep(d, 'world.activeVehicle', 'p95')],
  ['job.save p95 (ms)', (d) => ep(d, 'job.save', 'p95')],
  ['worker.complete p95 (ms)', (d) => ep(d, 'worker.complete', 'p95')],
  ['완료 작업 / 생성 작업', (d) => `${d.jobs.done} / ${d.jobs.created}`],
  ['접수→완료 평균 (ms)', (d) => d.jobs.endToEndMsAvg],
  ['GLB 다운로드 횟수', (d) => d.glb.downloads],
  ['WS 수신 KB/클라이언트/초', (d) => d.websocket.receivedKBPerClientPerSec],
  ['WS 수신 메시지 합계', (d) => d.websocket.receivedMessages],
  ['DB active 최대 / 평균', (d) => `${d.db.activeMax} / ${d.db.activeAvg}`],
  ['DB 연결 최대', (d) => d.db.totalMax],
  ['중복 claim · 중복 접수 · 이중 결제', (d) => `${d.worker.duplicateClaims} · ${d.jobs.duplicateCreateAccepted} · ${d.jobs.saveDoubleCharged}`],
];
// before = 변경 전, server = 변경 후 백엔드 + 예전 클라이언트 동작(2초 고정 폴링·GLB 매번), after = 변경 후 전체
const LABELS = [['before', '전'], ['server', '후(서버만)'], ['after', '후(전체)']];
for (const n of sizes) {
  const runs = LABELS.map(([l, title]) => { try { return [title, load(`${l}-${n}`)]; } catch { return null; } }).filter(Boolean);
  console.log(`\n#### ${n}명\n\n| 지표 | ${runs.map(([t]) => t).join(' | ')} |\n|---|${runs.map(() => '---:').join('|')}|`);
  for (const [name, f] of rows) console.log(`| ${name} | ${runs.map(([, d]) => f(d)).join(' | ')} |`);
}

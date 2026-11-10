// 1108 #3: hunyuan-e2e 실행 결과(JSON) 여러 개 → summary.csv + 표(markdown, stdout)
//   node tools/vehicle-ai-eval/summarize.mjs <evidence dir> run1.json run2.json ...
//   seed/buildId 재현: 같은 sampleId 가 여러 실행에 있으면 buildId · seed · GLB sha256 일치 여부를 센다.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, ...files] = process.argv.slice(2);
const runs = files.map((f) => ({ file: f, ...JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
const cols = ['runId', 'samples', 'expectedPass', 'firstTrySuccess', 'succeeded', 'retried', 'modelBody', 'templateFallback',
  'expectMatch', 'p50s', 'p95s', 'maxs', 'glbOk', 'symmetryOk', 'wheelOk', 'wheelMaskOk', 'shared', 'shareOk', 'errorCodes', 'fallbackReasons'];
const line = (r) => [r.runId ?? r.file, r.samples, r.expectedPass, r.firstTrySuccess, r.succeeded, r.retried, r.modelBody, r.templateFallback,
  r.expectMatch, r.jobSec?.p50, r.jobSec?.p95, r.jobSec?.max, r.checks?.glbOk, r.checks?.symmetryOk, r.checks?.wheelOk, r.checks?.wheelMaskOk,
  r.share?.length ?? 0, r.shareOk ?? 0, JSON.stringify(r.errorCodes ?? {}), JSON.stringify(r.fallbackReasons ?? {})];
const csv = [cols.join(','), ...runs.map((r) => line(r).map((v) => (typeof v === 'string' && /[,"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v ?? '')).join(','))].join('\n');
writeFileSync(join(dir, 'summary.csv'), csv + '\n');

// 재현성
const bySample = new Map();
for (const r of runs) for (const row of r.rows ?? []) if (row.status === 'SUCCEEDED') {
  if (!bySample.has(row.sampleId)) bySample.set(row.sampleId, []);
  bySample.get(row.sampleId).push(row);
}
const repeated = [...bySample.entries()].filter(([, rows]) => rows.length > 1);
const same = (rows, k) => rows.every((x) => x[k] != null && x[k] === rows[0][k]);
const repro = {
  samples: repeated.length,
  buildIdSame: repeated.filter(([, rows]) => same(rows, 'buildId')).length,
  seedSame: repeated.filter(([, rows]) => same(rows, 'seed')).length,
  glbSame: repeated.filter(([, rows]) => same(rows, 'glbSha256')).length,
  bodySame: repeated.filter(([, rows]) => same(rows, 'bodySource')).length,
  glbDiffers: repeated.filter(([, rows]) => !same(rows, 'glbSha256')).map(([id]) => id),
};

const md = ['| 실행 | 샘플 | 첫 시도 성공 | AI 모델 본체 | 템플릿 대체 | 기대 판정 일치 | 생성 p50 / p95 / max (s) | GLB · 대칭 · 휠 | 저장→선택→원격→주행 | 실패 코드 |',
  '|---|---:|---:|---:|---:|---:|---|---|---|---|',
  ...runs.map((r) => `| ${r.runId ?? r.file} | ${r.samples} | ${r.firstTrySuccess}/${r.expectedPass} | ${r.modelBody} | ${r.templateFallback} | ${r.expectMatch}/${r.samples} | ${r.jobSec?.p50 ?? '-'} / ${r.jobSec?.p95 ?? '-'} / ${r.jobSec?.max ?? '-'} | ${r.checks?.glbOk}/${r.checks?.symmetryOk}/${r.checks?.wheelOk} of ${r.checks?.of} | ${r.shareOk ?? 0}/${r.share?.length ?? 0} | ${Object.entries(r.errorCodes ?? {}).map(([k, v]) => `${k}×${v}`).join(' ') || '-'} |`),
  '', `재현(같은 입력 반복 ${repro.samples}건): buildId ${repro.buildIdSame}/${repro.samples} · seed ${repro.seedSame}/${repro.samples} · GLB 바이트 ${repro.glbSame}/${repro.samples} · 몸통 종류 ${repro.bodySame}/${repro.samples}`
    + (repro.glbDiffers.length ? ` (GLB 다름: ${repro.glbDiffers.join(', ')})` : '')];
console.log(md.join('\n'));
writeFileSync(join(dir, 'reproducibility.json'), JSON.stringify(repro, null, 2));

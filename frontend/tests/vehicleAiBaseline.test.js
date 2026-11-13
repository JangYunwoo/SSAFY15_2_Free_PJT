// @covers tools/vehicle-ai-eval/
// AI 자동차 품질 기준선(1단계) 측정 도구 회귀 테스트: manifest · 모드 분리 · fake 분리 · p50/p95 · 사람 평가 · 판정
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACCEPTANCE, MODEL, aggregateReviews, collectRows, gpuWindow, judgeMode, median, modeMetrics, parseGpuSamples, parseReviewCsv, percentile,
  reviewToCsv, summarizeByMode, toRunSamples, validateManifest, validateReview,
} from '../../tools/vehicle-ai-eval/baseline-lib.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = join(REPO, 'tools/vehicle-ai-eval/baseline.mjs');
const H = (c) => c.repeat(64);

function sample(id, mode, extra = {}) {
  return { sampleId: id, mode, difficulty: mode === 'GAME_DESIGN' ? 'ROUGH' : 'OUTDOOR', views: { FRONT: `${id}.png` },
    sha256: { FRONT: H('a') }, source: 'synthetic', license: 'repo test asset', expected: 'pass', ...extra };
}
function manifest(samples) {
  return { version: 1, createdAt: '2026-11-12', model: { ...MODEL }, samples };
}
function row(id, extra = {}) {
  return { sampleId: id, jobId: `job-${id}`, status: 'SUCCEEDED', attempts: 0, jobMs: 30000, bodySource: 'model', provider: 'hunyuan',
    modelName: 'tencent/Hunyuan3D-2mv', modelVersion: MODEL.version, bytes: 1000, triangles: 40000, glbOk: true, symmetryOk: true,
    qualityFailures: [], ...extra };
}

test('manifest: 올바른 형식은 오류가 없다', () => {
  assert.deepEqual(validateManifest(manifest([sample('g1', 'GAME_DESIGN'), sample('p1', 'REALISTIC_PHOTO')])), []);
});

test('manifest: 중복 sampleId 를 거절한다', () => {
  const errors = validateManifest(manifest([sample('g1', 'GAME_DESIGN'), sample('g1', 'GAME_DESIGN')]));
  assert.ok(errors.some((e) => e.includes('sampleId 중복')), errors.join('\n'));
});

test('manifest: SHA-256 은 소문자 16진수 64자여야 한다', () => {
  for (const bad of ['abc', H('A'), H('g'), `${H('a')}0`, undefined]) {
    const errors = validateManifest(manifest([sample('g1', 'GAME_DESIGN', { sha256: { FRONT: bad } })]));
    assert.ok(errors.some((e) => e.includes('sha256.FRONT')), `${bad}: ${errors.join('\n')}`);
  }
  // view 없는 sha256 도 오류
  const extra = validateManifest(manifest([sample('g1', 'GAME_DESIGN', { sha256: { FRONT: H('a'), RIGHT: H('b') } })]));
  assert.ok(extra.some((e) => e.includes('sha256.RIGHT')));
});

test('manifest: mode · difficulty · source · expected · 모델을 검사한다', () => {
  assert.ok(validateManifest(manifest([sample('x', 'PHOTO')])).some((e) => e.includes('mode')));
  assert.ok(validateManifest(manifest([sample('x', 'GAME_DESIGN', { difficulty: 'OUTDOOR' })])).some((e) => e.includes('difficulty')));
  assert.ok(validateManifest(manifest([sample('x', 'GAME_DESIGN', { source: 'web' })])).some((e) => e.includes('source')));
  assert.ok(validateManifest(manifest([sample('x', 'GAME_DESIGN', { difficulty: 'FAILURE_INPUT' })])).some((e) => e.includes('expected=reject')));
  assert.ok(validateManifest({ ...manifest([]), model: { name: 'Other', version: 'v' } }).some((e) => e.includes('model')));
  assert.ok(validateManifest(manifest([sample('x', 'GAME_DESIGN', { views: { RIGHT: 'a.png' }, sha256: { RIGHT: H('a') } })])).some((e) => e.includes('FRONT')));
  assert.deepEqual(validateManifest([]), ['manifest 는 객체여야 한다']);
});

test('manifest → hunyuan-e2e 샘플: mode 로 거르고 expected 를 expect 로', () => {
  const m = manifest([sample('g1', 'GAME_DESIGN'), sample('p1', 'REALISTIC_PHOTO', { expected: 'reject', difficulty: 'FAILURE_INPUT' })]);
  assert.deepEqual(toRunSamples(m, { mode: 'REALISTIC_PHOTO' }).map((s) => [s.sampleId, s.mode, s.expect]), [['p1', 'REALISTIC_PHOTO', 'reject']]);
  assert.equal(toRunSamples(m).length, 2);
});

test('p50 / p95 는 최근접 순위, 빈 데이터는 null', () => {
  const xs = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.equal(percentile(xs, 50), 10);
  assert.equal(percentile(xs, 95), 19);
  assert.equal(percentile([7], 95), 7);
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([null, undefined, NaN], 50), null);
  assert.equal(median([3, 1, 2, 4]), 2.5);
  assert.equal(median([]), null);
});

test('모드 분리 · fallback 은 Hunyuan 본체 성공에서 뺀다', () => {
  const m = manifest([sample('g1', 'GAME_DESIGN'), sample('g2', 'GAME_DESIGN'), sample('p1', 'REALISTIC_PHOTO')]);
  const { rows } = collectRows(m, [{ runId: 'r1', rows: [row('g1'), row('g2', { bodySource: 'template', qualityFailures: ['TOO_WIDE'] }), row('p1')] }]);
  const by = summarizeByMode(m, rows);
  assert.deepEqual([by.GAME_DESIGN.samples, by.REALISTIC_PHOTO.samples], [2, 1]);
  assert.deepEqual(by.GAME_DESIGN.serviceSuccess, { n: 2, of: 2, rate: 1 });
  assert.deepEqual(by.GAME_DESIGN.hunyuanBody, { n: 1, of: 2, rate: 0.5 });
  assert.deepEqual(by.GAME_DESIGN.templateFallback, { n: 1, of: 2, rate: 0.5 });
  assert.deepEqual(by.GAME_DESIGN.qualityFailureReasons, { TOO_WIDE: 1 });
  assert.deepEqual(by.REALISTIC_PHOTO.hunyuanBody, { n: 1, of: 1, rate: 1 });
});

test('fake · provider 불명 · 다른 모델 줄은 지표에서 빼고 따로 센다', () => {
  const m = manifest([sample('g1', 'GAME_DESIGN'), sample('g2', 'GAME_DESIGN'), sample('g3', 'GAME_DESIGN'), sample('g4', 'GAME_DESIGN')]);
  const { rows, excluded } = collectRows(m, [{ runId: 'r', rows: [
    row('g1', { provider: 'fake' }),
    row('g2', { provider: null, status: 'FAILED', bodySource: undefined }),
    row('g3', { modelVersion: 'hunyuan3d-dit-v2-mv' }),
    row('g4'),
    row('zz'),
  ] }]);
  assert.deepEqual(rows.map((r) => r.sampleId), ['g4']);
  assert.deepEqual(excluded.map((e) => e.reason).sort(), ['MODEL_VERSION_hunyuan3d-dit-v2-mv', 'NOT_IN_MANIFEST', 'PROVIDER_FAKE', 'PROVIDER_UNKNOWN']);
  // 실패 줄은 metadata 가 없다: 실행이 밝힌 워커 provider 로 판단
  const viaRun = collectRows(m, [{ runId: 'r', workerProvider: 'hunyuan', rows: [row('g2', { provider: null, status: 'FAILED' })] }]);
  assert.equal(viaRun.rows[0].providerFrom, 'run');
});

test('작업 접수 전 오류(업로드 실패 · 입력 sha256 불일치)는 모델 실패로 세지 않고 따로 뺀다', () => {
  const m = manifest(['a', 'b', 'c'].map((id) => sample(id, 'GAME_DESIGN')));
  const { rows, excluded } = collectRows(m, [{ runId: 'r', workerProvider: 'hunyuan', rows: [
    row('a', { jobId: undefined, status: 'ERROR', errorCode: '업로드 PUT 404', provider: null }),
    row('b', { jobId: undefined, status: 'INPUT_SHA_MISMATCH', errorCode: 'INPUT_SHA_MISMATCH', provider: null }),
    row('c', { status: 'FAILED', errorCode: 'INPUT_EMPTY', provider: null }),
  ] }]);
  assert.deepEqual(rows.map((r) => r.sampleId), ['c']);
  assert.deepEqual(excluded.map((e) => e.reason), ['NOT_SUBMITTED_ERROR', 'NOT_SUBMITTED_INPUT_SHA_MISMATCH']);
  const x = modeMetrics(m.samples, rows);
  assert.deepEqual(x.failure, { n: 1, of: 1, rate: 1 });
  assert.deepEqual(x.missingResults, ['a', 'b']);
});

test('실패 작업 · 재시도 · 시간 초과 · cold/warm 집계', () => {
  const m = manifest(['a', 'b', 'c', 'd'].map((id) => sample(id, 'GAME_DESIGN')));
  const { rows } = collectRows(m, [{ runId: 'r', rows: [
    row('a', { coldStart: true, jobMs: 150000 }),
    row('b', { attempts: 1, jobMs: 40000 }),
    row('c', { status: 'FAILED', errorCode: 'OUTPUT_BOUNDS_INVALID', bodySource: undefined }),
    row('d', { status: 'TIMEOUT_LOCAL', errorCode: null, bodySource: undefined }),
  ] }]);
  const x = modeMetrics(m.samples, rows);
  assert.deepEqual(x.firstTrySuccess, { n: 1, of: 4, rate: 0.25 });
  assert.deepEqual(x.serviceSuccess, { n: 2, of: 4, rate: 0.5 });
  assert.deepEqual(x.failure, { n: 2, of: 4, rate: 0.5 });
  assert.deepEqual(x.retried, { n: 1, of: 4, rate: 0.25 });
  assert.deepEqual(x.errorCodes, { OUTPUT_BOUNDS_INVALID: 1, TIMEOUT_LOCAL: 1 });
  assert.equal(x.coldSec.max, 150);
  assert.deepEqual([x.warmSec.p95, x.warmSec.n], [40, 1]);
  assert.equal(x.jobSec.max, 150);
});

test('결과 일부 누락은 측정 안 됨으로 공개하고 분모에 넣지 않는다', () => {
  const m = manifest(['a', 'b', 'c'].map((id) => sample(id, 'REALISTIC_PHOTO')));
  const { rows } = collectRows(m, [{ runId: 'r', rows: [row('a')] }]);
  const x = modeMetrics(m.samples, rows);
  assert.equal(x.measured, 1);
  assert.deepEqual(x.missingResults, ['b', 'c']);
  assert.deepEqual(x.serviceSuccess, { n: 1, of: 1, rate: 1 });
});

test('빈 데이터: 비율 · 시간은 null, 판정은 INCOMPLETE', () => {
  const x = modeMetrics([], []);
  assert.equal(x.serviceSuccess.rate, null);
  assert.equal(x.jobSec.p95, null);
  assert.equal(x.glbAvgBytes, null);
  assert.equal(judgeMode(x, null).verdict, 'INCOMPLETE');
});

test('실패 입력: FAILED 만 거절로 세고 성공하면 잘못 통과로', () => {
  const m = manifest(['f1', 'f2', 'f3'].map((id) => sample(id, 'REALISTIC_PHOTO', { difficulty: 'FAILURE_INPUT', expected: 'reject' })));
  const { rows } = collectRows(m, [{ runId: 'r', workerProvider: 'hunyuan', rows: [
    row('f1', { status: 'FAILED', errorCode: 'INPUT_VIEW_MISMATCH', provider: null }),
    row('f2'),
    row('f3', { status: 'ERROR', errorCode: 'fetch failed', provider: null }),
  ] }]);
  const x = modeMetrics(m.samples, rows);
  assert.equal(x.failureInputs.correctlyRejected, 1);
  assert.deepEqual(x.failureInputs.wronglyAccepted, ['f2']);
  assert.deepEqual(x.failureInputs.notJudged, ['f3']);
  assert.deepEqual(x.failureInputs.errorCodes, { INPUT_VIEW_MISMATCH: 1 });
  assert.equal(x.serviceSuccess.of, 0); // 실패 입력은 성공률 분모에 넣지 않는다
});

test('GPU 샘플: 구간 최대 메모리 · 평균 사용률, 깨진 줄은 건너뜀', () => {
  const text = [
    JSON.stringify({ t: '2026-11-12T00:00:00.000Z', memUsedMiB: 1000, util: 0 }),
    'not json',
    JSON.stringify({ t: '2026-11-12T00:00:01.000Z', memUsedMiB: 5000, util: 90 }),
    JSON.stringify({ t: '2026-11-12T00:00:02.000Z', memUsedMiB: 4000, util: 70 }),
  ].join('\n');
  const s = parseGpuSamples(text);
  assert.equal(s.length, 3);
  assert.deepEqual(gpuWindow(s, '2026-11-12T00:00:01.000Z', '2026-11-12T00:00:02.000Z'), { samples: 2, maxMemUsedMiB: 5000, avgUtilPct: 80 });
  assert.equal(gpuWindow(s, '2026-11-12T01:00:00Z', '2026-11-12T02:00:00Z'), null);
  assert.equal(gpuWindow(s, null, undefined), null);
});

const GAME_SCORES = { looksLikeCar: 4, keepsOriginalFeatures: 4, naturalProportions: 4, noBrokenParts: 4, wantInGame: 4, overall: 4 };

test('사람 평가 JSON 검증: 점수 범위 · 모드 · 결함 종류 · 중복', () => {
  const m = manifest([sample('g1', 'GAME_DESIGN'), sample('p1', 'REALISTIC_PHOTO')]);
  assert.deepEqual(validateReview({ version: 1, raterId: 'r1', reviews: [{ sampleId: 'g1', mode: 'GAME_DESIGN', scores: GAME_SCORES, critical: [] }] }, m), []);
  const bad = validateReview({ version: 1, raterId: '', reviews: [
    { sampleId: 'g1', mode: 'GAME_DESIGN', scores: { ...GAME_SCORES, overall: 6 }, critical: ['BROKEN'] },
    { sampleId: 'g1', mode: 'GAME_DESIGN', scores: GAME_SCORES },
    { sampleId: 'p1', mode: 'GAME_DESIGN', scores: GAME_SCORES },
    { sampleId: 'zz', mode: 'GAME_DESIGN', scores: GAME_SCORES },
  ] }, m);
  for (const needle of ['raterId', 'scores.overall', '알 수 없는 치명적 결함', 'sampleId 중복', 'manifest(REALISTIC_PHOTO)', 'manifest 에 없는', '이 모드에 없는 질문']) {
    assert.ok(bad.some((e) => e.includes(needle)), `${needle}\n${bad.join('\n')}`);
  }
});

test('사람 평가 CSV: 내보내기 → 읽기 왕복, 따옴표 · 쉼표 메모 유지, 잘못된 값 거절', () => {
  const m = manifest([sample('g1', 'GAME_DESIGN')]);
  const review = { version: 1, raterId: 'r1', reviews: [{ sampleId: 'g1', mode: 'GAME_DESIGN', scores: GAME_SCORES, critical: ['WHEEL_ERROR', 'NOT_A_CAR'], notes: '바퀴 "셋", 이상' }] };
  const parsed = parseReviewCsv(reviewToCsv(review), m);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.reviews[0].reviews[0], review.reviews[0]);
  const broken = reviewToCsv(review).replace(',4,4,4,4,4,4,', ',4,4,4,4,4,x,');
  assert.ok(parseReviewCsv(broken, m).errors.length > 0);
  assert.deepEqual(parseReviewCsv('', m).errors, ['CSV 가 비었다']);
});

test('평가자 중앙값 · 평가자 간 차이 · 치명적 결함은 2명 이상 선택 시 확정', () => {
  const m = manifest([sample('g1', 'GAME_DESIGN'), sample('g2', 'GAME_DESIGN')]);
  const rate = (raterId, overall1, crit1, overall2) => ({ version: 1, raterId, reviews: [
    { sampleId: 'g1', mode: 'GAME_DESIGN', scores: { ...GAME_SCORES, overall: overall1 }, critical: crit1 },
    { sampleId: 'g2', mode: 'GAME_DESIGN', scores: { ...GAME_SCORES, overall: overall2 }, critical: [] },
  ] });
  const agg = aggregateReviews([rate('a', 5, ['WHEEL_ERROR'], 2), rate('b', 2, ['WHEEL_ERROR'], 3), rate('c', 4, ['NOT_A_CAR'], 3)], m);
  assert.equal(agg.samples.g1.median.overall, 4);
  assert.equal(agg.samples.g1.overallSpread, 3);
  assert.deepEqual(agg.samples.g1.criticalConfirmed, ['WHEEL_ERROR']); // NOT_A_CAR 는 1표라 확정 아님
  assert.deepEqual(agg.samples.g2.criticalConfirmed, []);
  const g = agg.byMode.GAME_DESIGN;
  assert.deepEqual([g.ratedSamples, g.minRatersPerSample, g.satisfiedShare, g.meanOverall, g.criticalShare], [2, 3, 0.5, 3.5, 0.5]);
  assert.equal(agg.byMode.REALISTIC_PHOTO.ratedSamples, 0);
});

test('판정: 샘플 · 평가자 부족은 INCOMPLETE, 다 채우면 PASS / FAIL', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `g${i}`);
  const m = manifest(ids.map((id) => sample(id, 'GAME_DESIGN')));
  const { rows } = collectRows(m, [{ runId: 'r', rows: ids.map((id) => row(id)) }]);
  const x = modeMetrics(m.samples, rows);
  const good = { ratedSamples: 30, minRatersPerSample: 3, satisfiedShare: 0.9, meanOverall: 4.2, criticalShare: 0.05 };
  assert.equal(judgeMode(x, good).verdict, 'PASS');
  assert.equal(judgeMode(x, { ...good, minRatersPerSample: 2 }).verdict, 'INCOMPLETE');
  assert.equal(judgeMode(x, null).verdict, 'INCOMPLETE');
  assert.equal(judgeMode(x, { ...good, meanOverall: 3.9 }).verdict, 'FAIL');
  assert.equal(judgeMode(x, { ...good, criticalShare: ACCEPTANCE.maxCriticalShare }).verdict, 'FAIL');
  const slow = modeMetrics(m.samples, rows.map((r) => ({ ...r, jobMs: 130000 })));
  assert.equal(judgeMode(slow, good).items.find((i) => i.id === 'warmP95Sec').status, 'FAIL');
  const few = modeMetrics(m.samples.slice(0, 10), rows.slice(0, 10));
  assert.equal(judgeMode(few, good).verdict, 'INCOMPLETE');
  // 목표 대상이 아닌 샘플(합성 등)만으로는 표본 조건을 채우지 못한다
  const synthetic = manifest(ids.map((id) => sample(id, 'GAME_DESIGN', { targetEligible: false })));
  assert.equal(judgeMode(modeMetrics(synthetic.samples, rows), good).items.find((i) => i.id === 'samples').status, 'INSUFFICIENT');
});

test('CLI: validate · summarize · review-template · review-board 가 파일을 만든다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vehicle-baseline-'));
  try {
    const m = manifest([sample('g1', 'GAME_DESIGN'), sample('p1', 'REALISTIC_PHOTO'), sample('p2', 'REALISTIC_PHOTO')]);
    writeFileSync(join(dir, 'm.json'), JSON.stringify(m));
    writeFileSync(join(dir, 'run.json'), JSON.stringify({ runId: 'r1', workerProvider: 'hunyuan', rows: [row('g1'), row('p1', { bodySource: 'template', qualityFailures: ['TOO_WIDE'] }), row('p2', { provider: 'fake' })] }));
    const review = { version: 1, raterId: 'r1', reviews: [{ sampleId: 'g1', mode: 'GAME_DESIGN', scores: GAME_SCORES, critical: [] }] };
    writeFileSync(join(dir, 'review.json'), JSON.stringify(review));
    execFileSync(process.execPath, [CLI, 'validate', join(dir, 'm.json')], { encoding: 'utf8' });
    execFileSync(process.execPath, [CLI, 'summarize', '--manifest', join(dir, 'm.json'), '--runs', join(dir, 'run.json'), '--reviews', join(dir, 'review.json'), '--out-dir', join(dir, 'out')], { encoding: 'utf8' });
    const summary = JSON.parse(readFileSync(join(dir, 'out', 'summary.json'), 'utf8'));
    assert.equal(summary.byMode.REALISTIC_PHOTO.measured, 1); // fake 줄 제외
    assert.equal(summary.excludedRows, 1);
    assert.equal(summary.byMode.REALISTIC_PHOTO.hunyuanBody.n, 0);
    assert.equal(summary.verdicts.GAME_DESIGN.verdict, 'INCOMPLETE');
    // 모드 × 출처 분리: 합성 줄만 있는 실사 모드 (fake p2 는 제외돼 측정 1)
    assert.deepEqual(Object.keys(summary.bySource.REALISTIC_PHOTO), ['synthetic']);
    assert.equal(summary.bySource.REALISTIC_PHOTO.synthetic.measured, 1);
    assert.match(readFileSync(join(dir, 'out', 'summary.md'), 'utf8'), /## 모드 × 출처/);
    for (const f of ['raw-results.json', 'summary.csv', 'summary.md', 'failures/failures.json']) assert.ok(existsSync(join(dir, 'out', f)), f);
    const failures = JSON.parse(readFileSync(join(dir, 'out', 'failures', 'failures.json'), 'utf8')).failures;
    assert.deepEqual(failures.map((f) => [f.sampleId, f.kind]), [['p1', 'TEMPLATE_FALLBACK']]);

    execFileSync(process.execPath, [CLI, 'review-template', '--manifest', join(dir, 'm.json'), '--out', join(dir, 'tpl.json')]);
    assert.equal(JSON.parse(readFileSync(join(dir, 'tpl.json'), 'utf8')).samples.length, 3);

    mkdirSync(join(dir, 'img'));
    for (const id of ['g1', 'p1', 'p2']) writeFileSync(join(dir, 'img', `${id}.png`), 'x');
    execFileSync(process.execPath, [CLI, 'review-board', '--manifest', join(dir, 'm.json'), '--raw', join(dir, 'out', 'raw-results.json'),
      '--images', join(dir, 'img'), '--out', join(dir, 'board'), '--three', join(dir, 'no-three')], { encoding: 'utf8' });
    const html = readFileSync(join(dir, 'board', 'index.html'), 'utf8');
    assert.ok(html.includes('"sampleId":"g1"') && html.includes('"sampleId":"p1"'));
    // 평가 전에는 모델 내부 정보(본체 종류 · fallback · provider)를 숨긴다
    const data = html.match(/const DATA = (.*);\r?\n/)[1];
    for (const hidden of ['bodySource', 'template', 'fallback', 'hunyuan', 'provider', 'TOO_WIDE']) assert.ok(!data.toLowerCase().includes(hidden.toLowerCase()), hidden);
    assert.ok(!data.includes('"p2"'), 'fake 줄은 평가판에 없음');
    assert.ok(!/https?:\/\/(?!127\.0\.0\.1)/.test(html.replace(/http:\/\/www\.w3\.org[^"]*/g, '')), '외부 주소 없음');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: 잘못된 manifest 는 종료 코드 2', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vehicle-baseline-'));
  try {
    writeFileSync(join(dir, 'm.json'), JSON.stringify(manifest([sample('g1', 'GAME_DESIGN'), sample('g1', 'GAME_DESIGN')])));
    assert.throws(() => execFileSync(process.execPath, [CLI, 'validate', join(dir, 'm.json')], { stdio: 'pipe' }), (e) => e.status === 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

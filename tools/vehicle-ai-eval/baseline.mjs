// ============================================================
//  AI 자동차 품질 기준선 (1단계) CLI — 측정만 한다 (모델 · 임계값 · fallback 정책은 건드리지 않음)
//
//  node tools/vehicle-ai-eval/baseline.mjs validate <dataset-manifest.json>
//  node tools/vehicle-ai-eval/baseline.mjs env --out environment.json [--python ai-worker/.venv/Scripts/python] [--hunyuan-repo C:/hunyuan/Hunyuan3D-2]
//        [--models-dir C:/hunyuan/models] [--dotenv .env] [--worker-log backend.log] [--checkpoint-sha]
//  node tools/vehicle-ai-eval/baseline.mjs gpu-sample --out gpu.jsonl [--interval-ms 1000]      (Ctrl+C 로 끝냄)
//  node tools/vehicle-ai-eval/baseline.mjs summarize --manifest m.json --runs a.json,b.json --out-dir <evidence>
//        [--gpu gpu.jsonl] [--reviews r1.json,r2.csv] [--env environment.json]
//  node tools/vehicle-ai-eval/baseline.mjs review-template --manifest m.json --out human-review-template.json
//  node tools/vehicle-ai-eval/baseline.mjs review-board --manifest m.json --raw raw-results.json --images <dir[,dir]> --glb <dir>
//        [--thumbs <dir>] --out <board dir (Git 밖)> [--three frontend/node_modules/three] [--serve 8765]
//
//  실제 GPU 실행은 tools/hunyuan-e2e.mjs (--manifest <기준선 manifest> --mode ...). 이 CLI 는 그 결과를 모드별로 집계한다.
// ============================================================
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACCEPTANCE, CRITICAL_DEFECTS, MODEL, MODES, REVIEW_CSV_COLUMNS, REVIEW_QUESTIONS, aggregateReviews, collectRows, gpuWindow,
  judgeMode, modeMetrics, parseGpuSamples, parseReviewCsv, summarizeByMode, validateManifest, validateReview,
} from './baseline-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const [cmd, ...rest] = process.argv.slice(2);
const opts = {};
const positional = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) {
    const next = rest[i + 1];
    opts[rest[i].slice(2)] = next === undefined || next.startsWith('--') ? 'true' : (i++, next);
  } else positional.push(rest[i]);
}
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const writeJson = (f, v) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };
const list = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : []);
const sh = (file, argv, opt = {}) => {
  try { return execFileSync(file, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000, ...opt }).trim(); } catch { return null; }
};

function loadManifest(file) {
  const m = readJson(file);
  const errors = validateManifest(m);
  if (errors.length) { console.error(`manifest 오류 ${errors.length}개:\n- ${errors.join('\n- ')}`); process.exit(2); }
  return m;
}

// ---------- validate ----------
function cmdValidate() {
  const file = positional[0] ?? opts.manifest;
  const m = loadManifest(file);
  const counts = {};
  for (const s of m.samples) counts[`${s.mode}/${s.difficulty}/${s.source}`] = (counts[`${s.mode}/${s.difficulty}/${s.source}`] ?? 0) + 1;
  console.log(JSON.stringify({ ok: true, samples: m.samples.length, counts }, null, 2));
}

// ---------- env ----------
function configDefaults() {
  // ai-worker/seoulisland_worker/config.py 의 기본값을 그대로 읽는다 (값을 이 파일에 베껴 두지 않음)
  const src = readFileSync(join(REPO, 'ai-worker/seoulisland_worker/config.py'), 'utf8');
  const out = {};
  for (const m of src.matchAll(/_as_(int|float|bool)\("(\w+)",\s*([^)]+?)\)/g)) out[m[2]] = m[3].trim();
  for (const m of src.matchAll(/_raw\("(\w+)",\s*"([^"]*)"\)/g)) out[m[1]] ??= m[2];
  const seedPerInput = src.match(/"SEED_PER_INPUT",\s*"(\w+)"/);
  if (seedPerInput) out.SEED_PER_INPUT = seedPerInput[1];
  return out;
}

function dotenvSettings(file) {
  // 비밀이 아닌 생성 설정만 읽는다 (WORKER_CREDENTIALS · 키 · 비밀번호는 읽지 않음)
  const allow = new Set(['LOW_VRAM', 'STEPS', 'OCTREE', 'GUIDANCE', 'MAX_FACES', 'SEED', 'SEED_PER_INPUT', 'CHUNKS', 'PHOTO_SEGMENTER',
    'GENERATION_PROVIDER', 'INCLUDE_COLOR', 'TARGET_CAR_LENGTH_M', 'MAX_WIDTH_RATIO', 'GENERATION_COST_COINS', 'HUNYUAN_REPO']);
  if (!file || !existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && allow.has(m[1])) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

function sha256File(file) {
  return new Promise((res, rej) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej);
  });
}

async function cmdEnv() {
  const py = opts.python ?? join(REPO, 'ai-worker/.venv/Scripts/python');
  const repo = opts['hunyuan-repo'] ?? null;
  const models = opts['models-dir'] ?? null;
  const gpu = sh('nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits']);
  const smiHead = sh('nvidia-smi', []);
  const torch = sh(py, ['-c', 'import json,torch;print(json.dumps({"torch":torch.__version__,"cuda":torch.version.cuda,"cudaAvailable":torch.cuda.is_available(),"device":torch.cuda.get_device_name(0) if torch.cuda.is_available() else None}))']);
  const ckptDir = models ? join(models, 'tencent', MODEL.name, MODEL.version) : null;
  const ckpt = ckptDir && existsSync(join(ckptDir, 'model.fp16.safetensors')) ? join(ckptDir, 'model.fp16.safetensors') : null;
  const defaults = configDefaults();
  const dotenv = dotenvSettings(opts.dotenv);
  // LocalWorkerLauncher 가 워커에 넘기는 설정 (그 밖의 값은 워커 기본값) — backend/.../LocalWorkerLauncher.java passThrough
  const launcherSrc = readFileSync(join(REPO, 'backend/src/main/java/com/ssafy/seoulisland/generation/worker/LocalWorkerLauncher.java'), 'utf8');
  const passThrough = [...(launcherSrc.match(/passThrough\(childEnv,([^;]+)\);/)?.[1].matchAll(/"([A-Z0-9_]+)"/g) ?? [])].map((m) => m[1]);
  const effective = {};
  for (const k of ['LOW_VRAM', 'STEPS', 'OCTREE', 'GUIDANCE', 'MAX_FACES', 'SEED', 'SEED_PER_INPUT', 'CHUNKS', 'PHOTO_SEGMENTER', 'INCLUDE_COLOR']) {
    const fromEnv = passThrough.includes(k) && dotenv[k] != null;
    effective[k] = { value: fromEnv ? dotenv[k] : defaults[k] ?? null, source: fromEnv ? '.env → LocalWorkerLauncher' : 'worker default (config.py)' };
  }
  const workerLog = opts['worker-log'] && existsSync(opts['worker-log']) ? readFileSync(opts['worker-log'], 'utf8') : '';
  const preflight = workerLog.match(/AI Worker 사전 점검 통과: GPU=([^\r\n]+?) provider=(\w+)/);
  const ollama = sh('curl', ['-s', '--max-time', '3', 'http://127.0.0.1:11434/api/ps']);
  const env = {
    collectedAt: new Date().toISOString(),
    os: { platform: os.platform(), release: os.release(), version: os.version?.() ?? null },
    cpu: { model: os.cpus()[0]?.model ?? null, logicalCores: os.cpus().length },
    ramGiB: +(os.totalmem() / 2 ** 30).toFixed(1),
    gpu: gpu ? { name: gpu.split(',')[0].trim(), vramMiB: Number(gpu.split(',')[1]), driver: gpu.split(',')[2].trim() } : null,
    nvidiaSmiCudaVersion: smiHead?.match(/CUDA Version:\s*([\d.]+)/)?.[1] ?? null,
    pytorch: torch ? JSON.parse(torch) : null,
    hunyuan: {
      repo: repo ? basename(repo) : null,
      commit: repo ? sh('git', ['-C', repo, 'rev-parse', 'HEAD']) : null,
      model: MODEL.name, subfolder: MODEL.version,
      checkpoint: ckpt ? { file: `${MODEL.name}/${MODEL.version}/model.fp16.safetensors`, bytes: statSync(ckpt).size,
        sha256: opts['checkpoint-sha'] === 'true' ? await sha256File(ckpt) : null } : null,
    },
    settings: effective,
    launcherPassThrough: passThrough,
    seedPolicy: `SEED_PER_INPUT=${effective.SEED_PER_INPUT.value}: 입력 checksum · 설정으로 seed 를 정한다 (같은 입력 = 같은 seed)`,
    workers: 1,
    workerProviderFromLog: preflight ? { gpu: preflight[1], provider: preflight[2] } : null,
    ollamaRunning: ollama != null,
    ollamaLoadedModels: (() => { try { return JSON.parse(ollama).models?.map((m) => m.name) ?? []; } catch { return null; } })(),
    backendCommit: sh('git', ['-C', REPO, 'rev-parse', 'HEAD']),
    ...(opts.extra ? readJson(opts.extra) : {}),
  };
  writeJson(opts.out ?? 'environment.json', env);
  console.log(JSON.stringify(env, null, 2));
}

// ---------- gpu-sample ----------
function cmdGpuSample() {
  const out = opts.out ?? 'gpu.jsonl';
  const every = Number(opts['interval-ms'] ?? 1000);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  const tick = () => {
    const line = sh('nvidia-smi', ['--query-gpu=memory.used,utilization.gpu', '--format=csv,noheader,nounits'], { timeout: 5000 });
    if (line) {
      const [mem, util] = line.split('\n')[0].split(',').map((x) => Number(x.trim()));
      appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), memUsedMiB: mem, util }) + '\n');
    }
  };
  tick();
  setInterval(tick, every);
}

// ---------- summarize ----------
const pctText = (r) => (r.rate == null ? '-' : `${r.n}/${r.of} (${(r.rate * 100).toFixed(1)}%)`);
const objText = (o) => Object.entries(o ?? {}).map(([k, v]) => `${k}×${v}`).join(' ') || '-';

function cmdSummarize() {
  const manifest = loadManifest(opts.manifest);
  const runFiles = list(opts.runs);
  const runs = runFiles.map((f) => ({ file: basename(f), ...readJson(f) }));
  const { rows, excluded } = collectRows(manifest, runs);
  const gpu = opts.gpu && existsSync(opts.gpu) ? parseGpuSamples(readFileSync(opts.gpu, 'utf8')) : null;
  for (const r of rows) r.gpu = gpu ? gpuWindow(gpu, r.jobStartedAt ?? r.submittedAt, r.jobFinishedAt) : null;

  const reviewFiles = [];
  const reviewErrors = [];
  for (const f of list(opts.reviews)) {
    if (extname(f).toLowerCase() === '.csv') {
      const { reviews, errors } = parseReviewCsv(readFileSync(f, 'utf8'), manifest);
      reviewErrors.push(...errors.map((e) => `${basename(f)}: ${e}`));
      if (!errors.length) reviewFiles.push(...reviews);
    } else {
      const r = readJson(f);
      const errors = validateReview(r, manifest);
      reviewErrors.push(...errors.map((e) => `${basename(f)}: ${e}`));
      if (!errors.length) reviewFiles.push(r);
    }
  }
  const review = reviewFiles.length ? aggregateReviews(reviewFiles, manifest) : null;
  const byMode = summarizeByMode(manifest, rows);
  // 모드 × 출처 (합성과 실제 데이터를 한 숫자로 섞어 읽지 않게)
  const bySource = Object.fromEntries(MODES.map((m) => [m, Object.fromEntries([...new Set(manifest.samples.filter((s) => s.mode === m).map((s) => s.source))]
    .map((src) => [src, modeMetrics(manifest.samples.filter((s) => s.mode === m && s.source === src), rows)]))]));
  const verdicts = Object.fromEntries(MODES.map((m) => [m, judgeMode(byMode[m], review?.byMode[m] ?? null)]));
  const gpuByMode = Object.fromEntries(MODES.map((m) => {
    const g = rows.filter((r) => r.mode === m && r.gpu);
    return [m, g.length ? { jobs: g.length, maxMemUsedMiB: Math.max(...g.map((r) => r.gpu.maxMemUsedMiB)),
      avgUtilPct: +(g.reduce((s, r) => s + (r.gpu.avgUtilPct ?? 0), 0) / g.length).toFixed(1) } : null];
  }));
  const stage = (r) => Object.fromEntries(Object.entries(r.timings ?? {}).filter(([, v]) => v != null));
  const out = opts['out-dir'];
  const raw = {
    version: 1, manifestCreatedAt: manifest.createdAt, model: manifest.model,
    runs: runs.map((r) => ({ file: r.file, runId: r.runId, mode: r.mode ?? null, startedAt: r.startedAt, finishedAt: r.finishedAt,
      workerProvider: r.workerProvider ?? null, coldFirst: r.coldFirst ?? null, samples: r.samples })),
    excluded,
    rows: rows.map((r) => ({ ...r, timings: stage(r) })),
  };
  writeJson(join(out, 'raw-results.json'), raw);
  const summary = {
    version: 1, generatedAt: new Date().toISOString(), model: manifest.model, acceptance: ACCEPTANCE,
    dataset: Object.fromEntries(MODES.map((m) => {
      const s = manifest.samples.filter((x) => x.mode === m);
      const by = (k) => s.reduce((o, x) => ((o[x[k]] = (o[x[k]] ?? 0) + 1), o), {});
      return [m, { samples: s.length, targetEligible: s.filter((x) => x.targetEligible !== false).length, byDifficulty: by('difficulty'), bySource: by('source'),
        multiView: s.filter((x) => Object.keys(x.views).length > 1).length }];
    })),
    byMode, bySource, gpuByMode, excludedRows: excluded.length, excludedReasons: excluded.reduce((o, e) => ((o[e.reason] = (o[e.reason] ?? 0) + 1), o), {}),
    humanReview: review ? { raters: review.raters, byMode: review.byMode, errors: reviewErrors } : { raters: [], byMode: null, errors: reviewErrors, status: 'NOT_MEASURED' },
    verdicts,
  };
  writeJson(join(out, 'summary.json'), summary);

  const cols = ['mode', 'samples', 'targetEligible', 'measured', 'missing', 'firstTrySuccess', 'serviceSuccess', 'hunyuanBody', 'templateFallback',
    'failure', 'retried', 'p50s', 'p95s', 'maxs', 'warmP50s', 'warmP95s', 'coldMaxs', 'glbAvgBytes', 'avgFaces', 'glbStructureOk',
    'failureInputsRejected', 'qualityFailureReasons', 'errorCodes', 'verdict'];
  const csvRows = MODES.map((m) => {
    const x = byMode[m];
    const r = (v) => (v.rate == null ? '' : v.rate);
    return [m, x.samples, x.targetEligibleSamples, x.measured, x.missingResults.length, r(x.firstTrySuccess), r(x.serviceSuccess), r(x.hunyuanBody),
      r(x.templateFallback), r(x.failure), r(x.retried), x.jobSec.p50, x.jobSec.p95, x.jobSec.max, x.warmSec.p50, x.warmSec.p95, x.coldSec.max,
      x.glbAvgBytes, x.avgFaces, r(x.glbStructureOk), `${x.failureInputs.correctlyRejected}/${x.failureInputs.measured}`,
      JSON.stringify(x.qualityFailureReasons), JSON.stringify(x.errorCodes), verdicts[m].verdict];
  });
  const cell = (v) => (v == null ? '' : /[,"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  writeFileSync(join(out, 'summary.csv'), [cols.join(','), ...csvRows.map((r) => r.map(cell).join(','))].join('\n') + '\n');

  const md = ['# 모드별 기준선 요약 (자동 생성 — baseline.mjs summarize)', '',
    '분모 = 결과가 있는 expected=pass 줄. template fallback 은 서비스 성공이지만 Hunyuan 본체 성공에 넣지 않음.', '',
    '| 지표 | 게임 디자인 (GAME_DESIGN) | 실사 사진 (REALISTIC_PHOTO) |', '|---|---|---|'];
  const rowMd = (label, f) => md.push(`| ${label} | ${MODES.map((m) => f(byMode[m], m)).join(' | ')} |`);
  rowMd('manifest 샘플 (목표 대상)', (x) => `${x.samples} (${x.targetEligibleSamples})`);
  rowMd('측정됨 / 결과 없음', (x) => `${x.measured} / ${x.missingResults.length}`);
  rowMd('첫 시도 성공', (x) => pctText(x.firstTrySuccess));
  rowMd('최종 서비스 성공', (x) => pctText(x.serviceSuccess));
  rowMd('Hunyuan 본체 사용', (x) => pctText(x.hunyuanBody));
  rowMd('템플릿 fallback', (x) => pctText(x.templateFallback));
  rowMd('실패', (x) => pctText(x.failure));
  rowMd('재시도', (x) => pctText(x.retried));
  rowMd('생성 p50 / p95 / max (s)', (x) => `${x.jobSec.p50 ?? '-'} / ${x.jobSec.p95 ?? '-'} / ${x.jobSec.max ?? '-'} (n=${x.jobSec.n})`);
  rowMd('warm p50 / p95 (s)', (x) => `${x.warmSec.p50 ?? '-'} / ${x.warmSec.p95 ?? '-'} (n=${x.warmSec.n})`);
  rowMd('cold (s)', (x) => (x.coldSec.n ? `${x.coldSec.max} (n=${x.coldSec.n})` : '-'));
  rowMd('GLB 평균 크기 / 평균 face', (x) => `${x.glbAvgBytes ?? '-'} B / ${x.avgFaces ?? '-'}`);
  rowMd('GLB 구조 검증', (x) => pctText(x.glbStructureOk));
  rowMd('대칭 통과', (x) => pctText(x.symmetryOk));
  rowMd('휠 마스크 ok (모델 본체 중)', (x) => pctText(x.wheelMaskOk));
  rowMd('품질 실패 사유 (fallback)', (x) => objText(x.qualityFailureReasons));
  rowMd('오류 코드 (실패)', (x) => objText(x.errorCodes));
  rowMd('실패 입력 거절', (x) => `${x.failureInputs.correctlyRejected}/${x.failureInputs.measured} ${objText(x.failureInputs.errorCodes)}${x.failureInputs.wronglyAccepted.length ? ` · **잘못 통과: ${x.failureInputs.wronglyAccepted.join(', ')}**` : ''}`);
  rowMd('GPU 최대 메모리 / 평균 사용률 (GPU 전체)', (_x, m) => (gpuByMode[m] ? `${gpuByMode[m].maxMemUsedMiB} MiB / ${gpuByMode[m].avgUtilPct}%` : '미측정'));
  rowMd('사람 평가', (_x, m) => (review?.byMode[m]?.ratedSamples ? `${review.byMode[m].ratedSamples}건 · 평균 ${review.byMode[m].meanOverall}` : '미측정'));
  rowMd('**합격선 판정**', (_x, m) => `**${verdicts[m].verdict}**`);
  md.push('', '## 모드 × 출처', '', '| 모드 | 출처 | 샘플 | 서비스 성공 | Hunyuan 본체 | 템플릿 fallback | warm p50 / p95 (s) | 품질 실패 사유 | 실패 입력 |',
    '|---|---|---:|---|---|---|---|---|---|');
  for (const m of MODES) for (const [src, x] of Object.entries(bySource[m])) {
    md.push(`| ${m} | ${src} | ${x.samples} | ${pctText(x.serviceSuccess)} | ${pctText(x.hunyuanBody)} | ${pctText(x.templateFallback)} | ${x.warmSec.p50 ?? '-'} / ${x.warmSec.p95 ?? '-'} | ${objText(x.qualityFailureReasons)} | ${x.failureInputs.measured ? `${x.failureInputs.correctlyRejected}/${x.failureInputs.measured} 거절` : '-'} |`);
  }
  md.push('', '## 합격선 항목별', '', '| 모드 | 항목 | 상태 | 값 | 기준 |', '|---|---|---|---|---|');
  for (const m of MODES) for (const it of verdicts[m].items) md.push(`| ${m} | ${it.id} | ${it.status} | ${JSON.stringify(it.value)} | ${it.target} |`);
  if (excluded.length) md.push('', `제외한 줄 ${excluded.length}개 (작업 미접수 · fake · provider 불명 · manifest 밖): ${objText(summary.excludedReasons)}`);
  writeFileSync(join(out, 'summary.md'), md.join('\n') + '\n');

  // 실패 · fallback · 기대와 다른 판정
  const failures = rows.filter((r) => r.status !== 'SUCCEEDED' || r.bodySource === 'template' || (r.expected === 'reject' && r.status === 'SUCCEEDED'))
    .map((r) => ({ runId: r.runId, sampleId: r.sampleId, mode: r.mode, difficulty: r.difficulty, expected: r.expected, jobId: r.jobId ?? null,
      status: r.status, attempts: r.attempts ?? null, errorCode: r.errorCode, errorMessage: r.errorMessage ?? null,
      kind: r.status !== 'SUCCEEDED' ? (r.expected === 'reject' ? 'EXPECTED_REJECT' : 'JOB_FAILED') : r.expected === 'reject' ? 'WRONGLY_ACCEPTED' : 'TEMPLATE_FALLBACK',
      bodySource: r.bodySource ?? null, fallbackReason: r.fallbackReason ?? null, qualityFailures: r.qualityFailures ?? [], viewCheck: r.viewCheck ?? null,
      symmetryError: r.symmetryError ?? null }));
  writeJson(join(out, 'failures', 'failures.json'), { version: 1, generatedAt: summary.generatedAt, failures });
  console.log(md.join('\n'));
  if (reviewErrors.length) console.error(`사람 평가 파일 오류 ${reviewErrors.length}개 (집계에서 뺌):\n- ${reviewErrors.join('\n- ')}`);
}

// ---------- review-template ----------
function reviewTemplate(manifest) {
  return {
    version: 1,
    instructions: '샘플마다 1~5점(1 매우 나쁨 · 5 매우 좋음). 치명적 결함은 해당하는 것만 critical 배열에. 모델 내부 정보(본체 종류 · fallback)는 평가 전에 보지 않는다.',
    questions: REVIEW_QUESTIONS,
    criticalDefects: CRITICAL_DEFECTS,
    csvColumns: REVIEW_CSV_COLUMNS,
    acceptance: ACCEPTANCE,
    example: { version: 1, raterId: 'rater-1', reviews: [] },
    samples: manifest.samples.filter((s) => s.expected === 'pass').map((s) => ({ sampleId: s.sampleId, mode: s.mode })),
  };
}
function cmdReviewTemplate() {
  const manifest = loadManifest(opts.manifest);
  writeJson(opts.out ?? 'human-review-template.json', reviewTemplate(manifest));
}

// ---------- review-board ----------
const THREE_FILES = ['build/three.module.js', 'build/three.core.js', 'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/controls/OrbitControls.js',
  'examples/jsm/utils/BufferGeometryUtils.js', 'examples/jsm/utils/SkeletonUtils.js'];

function cmdReviewBoard() {
  const manifest = loadManifest(opts.manifest);
  const raw = readJson(opts.raw);
  const out = resolve(opts.out);
  const three = resolve(opts.three ?? join(REPO, 'frontend/node_modules/three'));
  const items = [];
  mkdirSync(join(out, 'inputs'), { recursive: true });
  mkdirSync(join(out, 'glb'), { recursive: true });
  for (const r of raw.rows.filter((x) => x.status === 'SUCCEEDED' && x.expected === 'pass')) {
    const s = manifest.samples.find((x) => x.sampleId === r.sampleId);
    if (!s) continue;
    const inputs = Object.entries(s.views).map(([view, f]) => {
      const name = `${s.sampleId}-${view}${extname(f)}`;
      // --images 는 쉼표로 여러 폴더 (저장소 루트 · Git 밖 데이터 폴더): 파일이 있는 첫 폴더
      const root = list(opts.images).find((d) => existsSync(join(d, f)));
      if (!root) throw new Error(`입력 이미지가 없어요: ${f} (--images ${opts.images})`);
      copyFileSync(join(root, f), join(out, 'inputs', name));
      return { view, src: `inputs/${name}` };
    });
    const glb = opts.glb && existsSync(join(opts.glb, `${s.sampleId}.glb`)) ? `glb/${s.sampleId}.glb` : null;
    if (glb) copyFileSync(join(opts.glb, `${s.sampleId}.glb`), join(out, glb));
    let thumb = null;
    if (opts.thumbs && existsSync(join(opts.thumbs, `${s.sampleId}.png`))) {
      mkdirSync(join(out, 'thumbs'), { recursive: true });
      copyFileSync(join(opts.thumbs, `${s.sampleId}.png`), join(out, 'thumbs', `${s.sampleId}.png`));
      thumb = `thumbs/${s.sampleId}.png`;
    }
    // 평가자에게는 sampleId · mode · 입력 · 결과만. bodySource · fallback · provider 는 넣지 않는다
    items.push({ sampleId: s.sampleId, mode: s.mode, inputs, glb, thumb });
  }
  let viewer = false;
  if (existsSync(join(three, THREE_FILES[0]))) {
    for (const f of THREE_FILES) { mkdirSync(dirname(join(out, 'vendor/three', f)), { recursive: true }); copyFileSync(join(three, f), join(out, 'vendor/three', f)); }
    viewer = true;
  }
  const page = readFileSync(join(HERE, 'review-board.html'), 'utf8')
    .replace('/*__BOARD_DATA__*/null', JSON.stringify({ items, viewer, questions: REVIEW_QUESTIONS, critical: CRITICAL_DEFECTS, csvColumns: REVIEW_CSV_COLUMNS })
      .replace(/</g, '\\u003c'));
  writeFileSync(join(out, 'index.html'), page);
  console.log(`평가판: ${join(out, 'index.html')} (샘플 ${items.length}, 3D 보기 ${viewer ? '켜짐' : '꺼짐 — three 없음, 썸네일만'})`);
  if (opts.serve) serve(out, Number(opts.serve === 'true' ? 8765 : opts.serve));
}

function serve(root, port) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.json': 'application/json' };
  createServer((req, res) => {
    const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!path.startsWith(root + sep) || !existsSync(path) || statSync(path).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': types[extname(path).toLowerCase()] ?? 'application/octet-stream' });
    createReadStream(path).pipe(res);
  }).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/ (이 PC 에서만 열림, Ctrl+C 로 끝)`));
}

const COMMANDS = { validate: cmdValidate, env: cmdEnv, 'gpu-sample': cmdGpuSample, summarize: cmdSummarize, 'review-template': cmdReviewTemplate, 'review-board': cmdReviewBoard };
if (!COMMANDS[cmd]) {
  console.error(`사용: baseline.mjs <${Object.keys(COMMANDS).join(' | ')}> ... (파일 머리 주석 참고)`);
  process.exit(2);
}
await COMMANDS[cmd]();

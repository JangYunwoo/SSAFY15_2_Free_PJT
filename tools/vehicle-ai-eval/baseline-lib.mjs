// ============================================================
//  AI 자동차 품질 기준선 (1단계) — 순수 함수 모음 (입출력 없음, 테스트 대상)
//    manifest 검증 · 모드별 집계(게임 / 실사 분리) · 실제 Hunyuan 과 fake 분리 · p50/p95
//    사람 평가 JSON/CSV 검증 · 평가자 중앙값 · 치명적 결함 · 합격선 판정(PASS / FAIL / INCOMPLETE)
//  CLI: baseline.mjs. 실행 원본은 tools/hunyuan-e2e.mjs 의 결과 JSON(rows) 을 그대로 쓴다.
//
//  원칙
//  - template fallback 은 서비스 성공이지만 Hunyuan 모델 성공(modelBody)으로 세지 않는다.
//  - provider 가 hunyuan 으로 확인되지 않은 줄(fake · 알 수 없음)은 지표에서 빼고 따로 센다.
//  - manifest 에 있는데 결과가 없는 샘플은 '측정 안 됨'으로 세고 성공으로 추정하지 않는다.
// ============================================================

export const MODES = ['GAME_DESIGN', 'REALISTIC_PHOTO'];
export const SOURCES = ['user-provided', 'synthetic', 'licensed-public'];
export const VIEW_ROLES = ['FRONT', 'LEFT', 'RIGHT', 'BACK'];
export const EXPECTS = ['pass', 'reject'];
export const DIFFICULTIES = {
  GAME_DESIGN: ['ROUGH', 'NORMAL', 'DETAILED'],
  REALISTIC_PHOTO: ['SIMPLE_BACKGROUND', 'OUTDOOR', 'HARD'],
};
export const REAL_PROVIDER = 'hunyuan';
export const MODEL = { name: 'Hunyuan3D-2mv', version: 'hunyuan3d-dit-v2-mv-turbo' };
// 워커가 metadata.model 에 쓰는 값 (providers/hunyuan.py MODEL)
const MODEL_IDS = new Set([MODEL.name, `tencent/${MODEL.name}`]);
const SHA256 = /^[0-9a-f]{64}$/;
const SUCCEEDED = 'SUCCEEDED';

// 사람 평가 질문 (1~5점). 키는 내보내기 JSON/CSV 열 이름
export const REVIEW_QUESTIONS = {
  GAME_DESIGN: [
    ['looksLikeCar', '자동차로 보이나'],
    ['keepsOriginalFeatures', '원본 특징 유지'],
    ['naturalProportions', '비율 자연스러움'],
    ['noBrokenParts', '바퀴·창문·차체 깨짐 없음'],
    ['wantInGame', '게임에 넣고 싶나'],
    ['overall', '전체 만족도'],
  ],
  REALISTIC_PHOTO: [
    ['similarToOriginal', '원본과 비슷'],
    ['naturalShape', '형태 자연스러움'],
    ['visibleSideFeatures', '보이는 면 색상·특징 유지'],
    ['hiddenSidesNatural', '반대편·뒤쪽 자연스러움'],
    ['realisticMaterial', '재질 사실적'],
    ['overall', '전체 만족도'],
  ],
};
export const CRITICAL_DEFECTS = [
  ['NOT_A_CAR', '자동차로 안 보임'],
  ['MELTED_OR_TORN', '녹거나 찢어짐'],
  ['WHEEL_ERROR', '바퀴 위치·개수 오류'],
  ['SEVERE_ASYMMETRY', '심각한 좌우 비대칭'],
  ['DIFFERENT_VEHICLE', '원본과 전혀 다른 차량'],
  ['TOY_LIKE_FOR_PHOTO', '실사인데 장난감 같음'],
  ['GAME_STYLE_MISMATCH', '게임 모드인데 게임 디자인과 심하게 불일치'],
];
const DEFECT_IDS = new Set(CRITICAL_DEFECTS.map(([id]) => id));

// 9번 제안 합격선 (판정만 한다. 모델 · 임계값은 바꾸지 않는다)
export const ACCEPTANCE = {
  minSamples: 30,
  minRaters: 3,
  satisfiedScore: 4,
  satisfiedShare: 0.8,
  minMeanOverall: 4.0,
  maxCriticalShare: 0.1, // 미만
  maxFailureRate: 0.05, // 미만
  maxWarmP95Sec: 120, // 이하
  glbStructureShare: 1.0,
  criticalConfirmVotes: 2,
};

// ---------- 공통 ----------

/** 최근접 순위 백분위 (tools/hunyuan-e2e.mjs 의 pct 와 같은 정의). 빈 배열이면 null */
export function percentile(values, p) {
  const xs = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

export function median(values) {
  const xs = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const round = (v, d = 3) => (v == null ? null : +v.toFixed(d));
const sec = (ms) => (ms == null ? null : round(ms / 1000, 1));
const ratio = (n, of) => ({ n, of, rate: of ? round(n / of, 4) : null });
const countBy = (items, key) => {
  const out = {};
  for (const it of items) for (const k of [].concat(key(it))) if (k != null) out[k] = (out[k] ?? 0) + 1;
  return out;
};

// ---------- manifest ----------

/**
 * 기준선 manifest 검사. 오류 문자열 목록을 돌려준다 (빈 목록 = 유효).
 * 형식: { version: 1, createdAt, model: { name, version }, samples: [{ sampleId, mode, difficulty, views, sha256, source, license, expected }] }
 */
export function validateManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return ['manifest 는 객체여야 한다'];
  if (manifest.version !== 1) errors.push('version 은 1 이어야 한다');
  if (!manifest.createdAt) errors.push('createdAt 이 없다');
  if (manifest.model?.name !== MODEL.name || manifest.model?.version !== MODEL.version) {
    errors.push(`model 은 ${MODEL.name} / ${MODEL.version} 이어야 한다`);
  }
  if (!Array.isArray(manifest.samples)) return [...errors, 'samples 배열이 없다'];
  const seen = new Set();
  manifest.samples.forEach((s, i) => {
    const at = `samples[${i}]${s?.sampleId ? ` (${s.sampleId})` : ''}`;
    if (!s || typeof s !== 'object') { errors.push(`${at}: 객체가 아니다`); return; }
    if (typeof s.sampleId !== 'string' || !s.sampleId.trim()) errors.push(`${at}: sampleId 가 없다`);
    else if (seen.has(s.sampleId)) errors.push(`${at}: sampleId 중복`);
    else seen.add(s.sampleId);
    if (!MODES.includes(s.mode)) errors.push(`${at}: mode 는 ${MODES.join(' | ')} 중 하나`);
    else if (s.difficulty !== 'FAILURE_INPUT' && !DIFFICULTIES[s.mode].includes(s.difficulty)) {
      errors.push(`${at}: difficulty 는 ${[...DIFFICULTIES[s.mode], 'FAILURE_INPUT'].join(' | ')} 중 하나`);
    }
    if (!SOURCES.includes(s.source)) errors.push(`${at}: source 는 ${SOURCES.join(' | ')} 중 하나`);
    if (!s.license) errors.push(`${at}: license 가 없다`);
    if (!EXPECTS.includes(s.expected)) errors.push(`${at}: expected 는 pass | reject`);
    if (s.difficulty === 'FAILURE_INPUT' && s.expected !== 'reject') errors.push(`${at}: 실패 입력은 expected=reject`);
    const views = s.views && typeof s.views === 'object' ? Object.keys(s.views) : [];
    if (!views.length) errors.push(`${at}: views 가 없다`);
    if (!views.includes('FRONT')) errors.push(`${at}: views.FRONT 가 없다`);
    for (const v of views) {
      if (!VIEW_ROLES.includes(v)) errors.push(`${at}: 알 수 없는 view ${v}`);
      const h = s.sha256?.[v];
      if (!SHA256.test(h ?? '')) errors.push(`${at}: sha256.${v} 는 소문자 16진수 64자`);
    }
    for (const v of Object.keys(s.sha256 ?? {})) if (!views.includes(v)) errors.push(`${at}: sha256.${v} 에 해당하는 view 가 없다`);
  });
  return errors;
}

/** hunyuan-e2e.mjs 가 읽는 샘플 배열로 (기존 배열 형식과 같은 키 + mode) */
export function toRunSamples(manifest, { mode = null, ids = null } = {}) {
  return manifest.samples
    .filter((s) => (!mode || s.mode === mode) && (!ids || ids.includes(s.sampleId)) && s.usable !== false)
    .map((s) => ({ sampleId: s.sampleId, set: s.mode, mode: s.mode, views: s.views, sha256: s.sha256, expect: s.expected }));
}

// ---------- 실행 결과 → 기준선 줄 ----------

/** 줄의 provider 판정: 줄 metadata 가 먼저, 없으면(작업 실패 등) 실행이 밝힌 워커 provider */
export function rowProvider(row, run = {}) {
  if (row.provider) return { provider: row.provider, from: 'row' };
  if (run.workerProvider) return { provider: run.workerProvider, from: 'run' };
  return { provider: null, from: null };
}

/**
 * 여러 실행(JSON)을 manifest 기준으로 합친다. 같은 sampleId 가 여러 실행에 있으면 가장 마지막 실행의 줄.
 * real: provider=hunyuan(+모델명 일치) 인 줄 · excluded: fake / 알 수 없음 / 모델 다름 / manifest 에 없음
 */
export function collectRows(manifest, runs) {
  const bySample = new Map(manifest.samples.map((s) => [s.sampleId, s]));
  const latest = new Map();
  const excluded = [];
  for (const run of runs) {
    for (const row of run.rows ?? []) {
      const sample = bySample.get(row.sampleId);
      if (!sample) { excluded.push({ runId: run.runId ?? null, sampleId: row.sampleId, reason: 'NOT_IN_MANIFEST' }); continue; }
      // 작업이 접수되지 않은 줄(업로드 실패 · 입력 sha256 불일치 · 도구 오류)은 모델을 측정한 것이 아니다
      if (!row.jobId && row.status !== SUCCEEDED) {
        excluded.push({ runId: run.runId ?? null, sampleId: row.sampleId, reason: `NOT_SUBMITTED_${row.status ?? 'UNKNOWN'}`, detail: row.errorCode ?? null });
        continue;
      }
      const { provider, from } = rowProvider(row, run);
      if (provider !== REAL_PROVIDER) {
        excluded.push({ runId: run.runId ?? null, sampleId: row.sampleId, reason: provider ? `PROVIDER_${provider.toUpperCase()}` : 'PROVIDER_UNKNOWN' });
        continue;
      }
      if (row.modelName && !MODEL_IDS.has(row.modelName)) {
        excluded.push({ runId: run.runId ?? null, sampleId: row.sampleId, reason: `MODEL_${row.modelName}` });
        continue;
      }
      if (row.modelVersion && row.modelVersion !== MODEL.version) {
        excluded.push({ runId: run.runId ?? null, sampleId: row.sampleId, reason: `MODEL_VERSION_${row.modelVersion}` });
        continue;
      }
      latest.set(row.sampleId, { ...row, runId: run.runId ?? null, mode: sample.mode, difficulty: sample.difficulty,
        expected: sample.expected, targetEligible: sample.targetEligible !== false, provider, providerFrom: from });
    }
  }
  return { rows: manifest.samples.filter((s) => latest.has(s.sampleId)).map((s) => latest.get(s.sampleId)), excluded };
}

const isSuccess = (r) => r.status === SUCCEEDED;
// attempts = 백엔드 attemptCount = 시스템 재시도 횟수 (GenerationJob.requeue 가 올림). 첫 시도 = 0
const attempts = (r) => (typeof r.attempts === 'number' ? r.attempts : 0);

/** 한 모드(또는 묶음)의 지표. samples: manifest 샘플, rows: collectRows 의 real 줄 */
export function modeMetrics(samples, rows) {
  const ids = new Set(samples.map((s) => s.sampleId));
  const own = rows.filter((r) => ids.has(r.sampleId));
  const measuredIds = new Set(own.map((r) => r.sampleId));
  const passSamples = samples.filter((s) => s.expected === 'pass');
  const rejectSamples = samples.filter((s) => s.expected === 'reject');
  const pass = own.filter((r) => r.expected === 'pass');
  const reject = own.filter((r) => r.expected === 'reject');
  const ok = pass.filter(isSuccess);
  const okMs = ok.map((r) => r.jobMs);
  const warmMs = ok.filter((r) => !r.coldStart).map((r) => r.jobMs);
  const coldMs = ok.filter((r) => r.coldStart).map((r) => r.jobMs);
  const fallbacks = ok.filter((r) => r.bodySource === 'template');
  const failed = pass.filter((r) => !isSuccess(r));
  return {
    samples: samples.length,
    targetEligibleSamples: samples.filter((s) => s.targetEligible !== false).length,
    expectedPassSamples: passSamples.length,
    failureInputSamples: rejectSamples.length,
    measured: measuredIds.size,
    missingResults: samples.filter((s) => !measuredIds.has(s.sampleId)).map((s) => s.sampleId),
    // 아래 비율의 분모 = 결과가 있는 expected=pass 줄 (측정 안 된 샘플은 분모에 넣지 않고 missingResults 로 공개)
    firstTrySuccess: ratio(pass.filter((r) => isSuccess(r) && attempts(r) === 0).length, pass.length),
    serviceSuccess: ratio(ok.length, pass.length),
    hunyuanBody: ratio(ok.filter((r) => r.bodySource === 'model').length, pass.length),
    templateFallback: ratio(fallbacks.length, pass.length),
    unknownBody: ok.filter((r) => r.bodySource !== 'model' && r.bodySource !== 'template').length,
    failure: ratio(failed.length, pass.length),
    retried: ratio(pass.filter((r) => attempts(r) > 0).length, pass.length),
    jobSec: { p50: sec(percentile(okMs, 50)), p95: sec(percentile(okMs, 95)), max: sec(okMs.length ? Math.max(...okMs) : null), n: okMs.length },
    warmSec: { p50: sec(percentile(warmMs, 50)), p95: sec(percentile(warmMs, 95)), max: sec(warmMs.length ? Math.max(...warmMs) : null), n: warmMs.length },
    coldSec: { p50: sec(percentile(coldMs, 50)), max: sec(coldMs.length ? Math.max(...coldMs) : null), n: coldMs.length },
    glbAvgBytes: ok.length ? Math.round(mean(ok.map((r) => r.bytes).filter((b) => typeof b === 'number')) ?? 0) || null : null,
    avgFaces: ok.length ? Math.round(mean(ok.map((r) => r.triangles).filter((b) => typeof b === 'number')) ?? 0) || null : null,
    glbStructureOk: ratio(ok.filter((r) => r.glbOk === true).length, ok.length),
    symmetryOk: ratio(ok.filter((r) => r.symmetryOk === true).length, ok.length),
    wheelMaskOk: ratio(ok.filter((r) => r.wheelMask?.ok === true).length, ok.filter((r) => r.bodySource === 'model').length),
    qualityFailureReasons: countBy(fallbacks, (r) => (r.qualityFailures?.length ? r.qualityFailures : [r.fallbackReason ?? 'UNKNOWN'])),
    errorCodes: countBy(failed, (r) => r.errorCode ?? r.status ?? 'UNKNOWN'),
    failureInputs: {
      measured: reject.length,
      // 작업이 FAILED 로 끝나야 '거절'. 도구 오류(ERROR) · 시간 초과는 거절로 세지 않는다
      correctlyRejected: reject.filter((r) => r.status === 'FAILED').length,
      wronglyAccepted: reject.filter(isSuccess).map((r) => r.sampleId),
      notJudged: reject.filter((r) => !isSuccess(r) && r.status !== 'FAILED').map((r) => r.sampleId),
      errorCodes: countBy(reject.filter((r) => r.status === 'FAILED'), (r) => r.errorCode ?? 'UNKNOWN'),
    },
  };
}

export function summarizeByMode(manifest, rows) {
  return Object.fromEntries(MODES.map((mode) => [mode, modeMetrics(manifest.samples.filter((s) => s.mode === mode), rows)]));
}

// ---------- GPU 샘플 (baseline.mjs gpu-sample 이 쓰는 JSON 줄) ----------

/** JSON 줄 텍스트 → [{ t(ms), memUsedMiB, util }]. 깨진 줄은 건너뛴다 */
export function parseGpuSamples(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const d = JSON.parse(line);
      const t = Date.parse(d.t);
      if (Number.isFinite(t) && Number.isFinite(d.memUsedMiB)) out.push({ t, memUsedMiB: d.memUsedMiB, util: Number.isFinite(d.util) ? d.util : null });
    } catch { /* 건너뜀 */ }
  }
  return out;
}

/** 시간 구간 [start, end] 의 GPU 전체 최대 메모리 · 평균 사용률 (프로세스별 아님) */
export function gpuWindow(samples, startIso, endIso) {
  const a = Date.parse(startIso), b = Date.parse(endIso);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const inside = samples.filter((s) => s.t >= a && s.t <= b);
  if (!inside.length) return null;
  const utils = inside.map((s) => s.util).filter((u) => u != null);
  return { samples: inside.length, maxMemUsedMiB: Math.max(...inside.map((s) => s.memUsedMiB)), avgUtilPct: utils.length ? round(mean(utils), 1) : null };
}

// ---------- 사람 평가 ----------

/** 평가 파일 하나 검사. { version:1, raterId, reviews:[{ sampleId, mode, scores:{..}, critical:[..], notes }] } */
export function validateReview(review, manifest) {
  const errors = [];
  if (!review || typeof review !== 'object') return ['평가 파일은 객체여야 한다'];
  if (review.version !== 1) errors.push('version 은 1 이어야 한다');
  if (typeof review.raterId !== 'string' || !review.raterId.trim()) errors.push('raterId 가 없다');
  if (!Array.isArray(review.reviews)) return [...errors, 'reviews 배열이 없다'];
  const bySample = new Map((manifest?.samples ?? []).map((s) => [s.sampleId, s]));
  const seen = new Set();
  review.reviews.forEach((r, i) => {
    const at = `reviews[${i}]${r?.sampleId ? ` (${r.sampleId})` : ''}`;
    const sample = bySample.get(r?.sampleId);
    if (!sample) { errors.push(`${at}: manifest 에 없는 sampleId`); return; }
    if (seen.has(r.sampleId)) errors.push(`${at}: 같은 평가자의 sampleId 중복`);
    seen.add(r.sampleId);
    if (r.mode !== sample.mode) errors.push(`${at}: mode 가 manifest(${sample.mode}) 와 다르다`);
    for (const [key] of REVIEW_QUESTIONS[sample.mode]) {
      const v = r.scores?.[key];
      if (!Number.isInteger(v) || v < 1 || v > 5) errors.push(`${at}: scores.${key} 는 1~5 정수`);
    }
    const known = new Set(REVIEW_QUESTIONS[sample.mode].map(([k]) => k));
    for (const key of Object.keys(r.scores ?? {})) if (!known.has(key)) errors.push(`${at}: 이 모드에 없는 질문 ${key}`);
    if (!Array.isArray(r.critical ?? [])) errors.push(`${at}: critical 은 배열`);
    for (const c of r.critical ?? []) if (!DEFECT_IDS.has(c)) errors.push(`${at}: 알 수 없는 치명적 결함 ${c}`);
  });
  return errors;
}

const CSV_FIXED = ['raterId', 'sampleId', 'mode'];
export const REVIEW_CSV_COLUMNS = [...CSV_FIXED, ...new Set(MODES.flatMap((m) => REVIEW_QUESTIONS[m].map(([k]) => k))), 'critical', 'notes'];

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** 평가 파일 → CSV (critical 은 ; 로 이음) */
export function reviewToCsv(review) {
  const lines = [REVIEW_CSV_COLUMNS.join(',')];
  for (const r of review.reviews ?? []) {
    lines.push(REVIEW_CSV_COLUMNS.map((c) => csvCell(
      c === 'raterId' ? review.raterId : c === 'sampleId' ? r.sampleId : c === 'mode' ? r.mode
        : c === 'critical' ? (r.critical ?? []).join(';') : c === 'notes' ? r.notes ?? '' : r.scores?.[c] ?? '')).join(','));
  }
  return lines.join('\n') + '\n';
}

function splitCsvLine(line) {
  const cells = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { cells.push(cur); cur = ''; } else cur += ch;
  }
  cells.push(cur);
  return cells;
}

/** CSV → 평가 파일 목록(평가자별). 줄바꿈이 든 칸은 지원하지 않는다 (내보내기가 notes 의 줄바꿈을 공백으로 바꿈) */
export function parseReviewCsv(text, manifest) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { reviews: [], errors: ['CSV 가 비었다'] };
  const header = splitCsvLine(lines[0]);
  const missing = CSV_FIXED.filter((c) => !header.includes(c));
  if (missing.length) return { reviews: [], errors: [`CSV 머리줄에 ${missing.join(', ')} 가 없다`] };
  const bySample = new Map((manifest?.samples ?? []).map((s) => [s.sampleId, s]));
  const byRater = new Map();
  const errors = [];
  lines.slice(1).forEach((line, i) => {
    const cells = splitCsvLine(line);
    const get = (c) => cells[header.indexOf(c)] ?? '';
    const rater = get('raterId');
    const sample = bySample.get(get('sampleId'));
    const scores = {};
    for (const [key] of sample ? REVIEW_QUESTIONS[sample.mode] : []) {
      const raw = get(key);
      scores[key] = /^\d+$/.test(raw.trim()) ? Number(raw) : raw === '' ? null : raw;
    }
    if (!byRater.has(rater)) byRater.set(rater, { version: 1, raterId: rater, reviews: [] });
    byRater.get(rater).reviews.push({ sampleId: get('sampleId'), mode: get('mode'), scores,
      critical: get('critical').split(';').map((s) => s.trim()).filter(Boolean), notes: get('notes') });
    if (!rater) errors.push(`줄 ${i + 2}: raterId 가 없다`);
  });
  const reviews = [...byRater.values()];
  for (const r of reviews) errors.push(...validateReview(r, manifest).map((e) => `${r.raterId || '?'}: ${e}`));
  return { reviews, errors };
}

/** 평가자 여러 명 → 샘플별 중앙값 · 평가자 간 차이 · 치명적 결함 확정 (2명 이상 선택) */
export function aggregateReviews(reviewFiles, manifest) {
  const bySample = new Map();
  const raters = new Set();
  for (const file of reviewFiles) {
    raters.add(file.raterId);
    for (const r of file.reviews ?? []) {
      if (!bySample.has(r.sampleId)) bySample.set(r.sampleId, []);
      bySample.get(r.sampleId).push({ raterId: file.raterId, ...r });
    }
  }
  const samples = {};
  for (const s of manifest.samples) {
    const list = bySample.get(s.sampleId) ?? [];
    if (!list.length) continue;
    const questions = REVIEW_QUESTIONS[s.mode].map(([k]) => k);
    const perQuestion = Object.fromEntries(questions.map((k) => [k, median(list.map((r) => r.scores?.[k]))]));
    const overalls = list.map((r) => r.scores?.overall).filter(Number.isFinite);
    const votes = countBy(list, (r) => [...new Set(r.critical ?? [])]);
    const confirmed = Object.entries(votes).filter(([, n]) => n >= ACCEPTANCE.criticalConfirmVotes).map(([k]) => k);
    samples[s.sampleId] = {
      mode: s.mode, raters: list.length, median: perQuestion,
      overallSpread: overalls.length ? Math.max(...overalls) - Math.min(...overalls) : null,
      criticalVotes: votes, criticalConfirmed: confirmed,
    };
  }
  const byMode = Object.fromEntries(MODES.map((mode) => {
    const rated = Object.entries(samples).filter(([, v]) => v.mode === mode);
    const overall = rated.map(([, v]) => v.median.overall).filter(Number.isFinite);
    return [mode, {
      ratedSamples: rated.length,
      minRatersPerSample: rated.length ? Math.min(...rated.map(([, v]) => v.raters)) : 0,
      satisfiedShare: overall.length ? round(overall.filter((o) => o >= ACCEPTANCE.satisfiedScore).length / overall.length, 4) : null,
      meanOverall: overall.length ? round(mean(overall), 3) : null,
      criticalShare: rated.length ? round(rated.filter(([, v]) => v.criticalConfirmed.length).length / rated.length, 4) : null,
      maxOverallSpread: rated.length ? Math.max(...rated.map(([, v]) => v.overallSpread ?? 0)) : null,
      criticalConfirmed: countBy(rated.flatMap(([, v]) => v.criticalConfirmed), (k) => k),
    }];
  }));
  return { raters: [...raters], samples, byMode };
}

// ---------- 판정 ----------

/**
 * 모드 하나의 합격선 판정. 측정이 모자라면 INCOMPLETE (실패 항목이 있어도 INCOMPLETE, 항목별 결과는 그대로 공개).
 * 모든 항목을 측정했을 때만 PASS / FAIL.
 */
export function judgeMode(metrics, review) {
  const A = ACCEPTANCE;
  const items = [];
  const add = (id, status, value, target) => items.push({ id, status, value, target });
  const evaluable = metrics.measured - metrics.failureInputs.measured;
  const eligible = metrics.targetEligibleSamples;
  add('samples', evaluable >= A.minSamples && eligible >= A.minSamples ? 'PASS' : 'INSUFFICIENT',
    { measured: evaluable, targetEligible: eligible }, `>= ${A.minSamples}`);
  const raters = review?.minRatersPerSample ?? 0;
  const rated = review?.ratedSamples ?? 0;
  add('raters', rated && raters >= A.minRaters ? 'PASS' : 'INSUFFICIENT', { ratedSamples: rated, minRatersPerSample: raters }, `>= ${A.minRaters}`);
  const humanOk = rated > 0;
  add('satisfiedShare', !humanOk ? 'NOT_MEASURED' : review.satisfiedShare >= A.satisfiedShare ? 'PASS' : 'FAIL', review?.satisfiedShare ?? null, `>= ${A.satisfiedShare}`);
  add('meanOverall', !humanOk ? 'NOT_MEASURED' : review.meanOverall >= A.minMeanOverall ? 'PASS' : 'FAIL', review?.meanOverall ?? null, `>= ${A.minMeanOverall}`);
  add('criticalShare', !humanOk ? 'NOT_MEASURED' : review.criticalShare < A.maxCriticalShare ? 'PASS' : 'FAIL', review?.criticalShare ?? null, `< ${A.maxCriticalShare}`);
  const fr = metrics.failure.rate;
  add('failureRate', fr == null ? 'NOT_MEASURED' : fr < A.maxFailureRate ? 'PASS' : 'FAIL', fr, `< ${A.maxFailureRate}`);
  const p95 = metrics.warmSec.p95;
  add('warmP95Sec', p95 == null ? 'NOT_MEASURED' : p95 <= A.maxWarmP95Sec ? 'PASS' : 'FAIL', p95, `<= ${A.maxWarmP95Sec}`);
  const glb = metrics.glbStructureOk.rate;
  add('glbStructure', glb == null ? 'NOT_MEASURED' : glb >= A.glbStructureShare ? 'PASS' : 'FAIL', glb, '= 1.0');
  add('templateFallback', 'REPORTED', metrics.templateFallback.rate, '공개만 (합격 조건 아님)');
  const scored = items.filter((i) => i.status !== 'REPORTED');
  const verdict = scored.some((i) => i.status === 'INSUFFICIENT' || i.status === 'NOT_MEASURED') ? 'INCOMPLETE'
    : scored.some((i) => i.status === 'FAIL') ? 'FAIL' : 'PASS';
  return { verdict, items };
}

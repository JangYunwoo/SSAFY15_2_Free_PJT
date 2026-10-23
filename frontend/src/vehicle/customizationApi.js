// ============================================================
//  차량 꾸미기 API (docs/api/vehicle-customization-api.md 그대로)
//  - 공통 규칙(세션·오류 본문·남의 것은 404)은 v1.js call() 이 처리
//  - Idempotency-Key 필수: 기준 차량 받기 · preset 만들기 · 복제 · 사진 분석 접수 (같은 동작 재시도는 같은 키로)
//  - 낙관적 잠금은 본문 version 하나로: PATCH 본문 · active PUT 본문 · DELETE ?version=
//  - 사진·decal 바이트는 기존 presign → 스토리지 → finalize (generationApi.uploadImage) 로 올린다
// ============================================================
import { call, newKey } from '../api/v1.js';
import { nextPollDelay } from '../api/pollPolicy.js';
import { uploadImage } from '../api/generationApi.js';
import { CONTRACT } from './schema.js';
import { encodePng, sha256Hex } from './png.js';

const enc = encodeURIComponent;

// ---------- 기준 차량 · 템플릿 ----------
export const grantBaseVehicle = (key = newKey()) => call('POST', '/me/base-vehicle', undefined, key);
export const getTemplate = (vehicleAssetId) => call('GET', `/vehicles/${enc(vehicleAssetId)}/template`);

// ---------- preset ----------
export function listCustomizations(vehicleAssetId, { cursor = null, size = CONTRACT.limits.presetPageDefault } = {}) {
  const q = new URLSearchParams({ size: String(Math.min(CONTRACT.limits.presetPageMax, Math.max(1, size))) });
  if (cursor) q.set('cursor', cursor);
  return call('GET', `/vehicles/${enc(vehicleAssetId)}/customizations?${q}`);
}
// 차 한 대 preset 은 최대 20개라 한두 쪽이면 다 온다. 그래도 커서는 끝까지 따라간다 (maxPages 까지)
export async function listAllCustomizations(vehicleAssetId, { maxPages = 5 } = {}) {
  const items = [];
  let cursor = null;
  for (let page = 0; page < maxPages; page++) {
    const res = await listCustomizations(vehicleAssetId, { cursor, size: CONTRACT.limits.presetPageMax });
    items.push(...(res?.items ?? []));
    cursor = res?.nextCursor ?? null;
    if (!cursor) break;
  }
  return items;
}
// origin: 사진 분석 후보에서 만든 디자인이면 { jobId, candidateId } — 서버가 확인하고 저장 기록에 사진 출처로 남긴다 (11단계)
export function createCustomization({ vehicleAssetId, name, data, activate = false, origin = null }, key = newKey()) {
  const body = { vehicleAssetId, data, activate };
  if (name) body.name = name;
  if (origin && data?.source !== 'manual') body.origin = { jobId: origin.jobId, candidateId: origin.candidateId };
  return call('POST', '/customizations', body, key);
}
export const getCustomization = (id) => call('GET', `/customizations/${enc(id)}`);
export function patchCustomization(id, { version, name, data }) {
  if (!Number.isInteger(version)) throw new TypeError('PATCH 에는 지금 version 이 필요해요');
  if (name === undefined && data === undefined) throw new TypeError('name 이나 data 중 하나는 있어야 해요');
  const body = { version };
  if (name !== undefined) body.name = name;
  if (data !== undefined) body.data = data;
  return call('PATCH', `/customizations/${enc(id)}`, body);
}
export const deleteCustomization = (id, version) => call('DELETE', `/customizations/${enc(id)}?version=${enc(version)}`);
export const cloneCustomization = (id, { name } = {}, key = newKey()) => call('POST', `/customizations/${enc(id)}/clone`, name ? { name } : {}, key);
export const activateCustomization = (vehicleAssetId, { customizationId, version }) =>
  call('PUT', `/vehicles/${enc(vehicleAssetId)}/active-customization`, { customizationId, version });
export const putArtifact = (customizationId, side, { version, fileId, rawRgbaSha256, bodyClass = 'OPEN', realModel = null }) =>
  call('PUT', `/customizations/${enc(customizationId)}/artifacts/${enc(side)}`, { version, fileId, rawRgbaSha256, bodyClass, ...(realModel ? { realModel } : {}) }, undefined, 15000);

// ---------- 사용자 decal ----------
export const createDecal = (fileId) => call('POST', '/customization-decals', { fileId }, undefined, 15000);

// ---------- 사진 분석 ----------
// rightsConfirmed: 사용자가 이 사진을 올릴 권리가 있다고 확인함 (서버가 true 일 때만 접수)
export const analyzeImage = ({ fileId, vehicleAssetId, templateCode, templateVersion, rightsConfirmed = false }, key = newKey()) =>
  call('POST', '/vehicle-images/analyze', { fileId, vehicleAssetId, templateCode, templateVersion, rightsConfirmed }, key);
export const getAnalysisJob = (jobId) => call('GET', `/vehicle-images/jobs/${enc(jobId)}`);
/** 새로고침 · 재접속 복구: 내 가장 최근 분석 (하루 안) · 없으면 null */
export const latestAnalysisJob = () => call('GET', '/vehicle-images/jobs/latest').then((r) => r ?? null);
/** 끝난 분석의 원본 사진 지우기 (후보는 남음) */
export const deleteAnalysisSource = (jobId) => call('DELETE', `/vehicle-images/jobs/${enc(jobId)}/source`);
export const retryAnalysis = (jobId) => call('POST', `/vehicle-images/jobs/${enc(jobId)}/retry`);
export const cancelAnalysis = (jobId) => call('POST', `/vehicle-images/jobs/${enc(jobId)}/cancel`);

const TERMINAL = new Set(CONTRACT.analysisJob.terminal);
export const isAnalysisDone = (status) => TERMINAL.has(status);

export const ANALYSIS_LABEL = {
  QUEUED: '차례를 기다리는 중', ANALYZING: '사진을 살펴보는 중', REMOVING_BACKGROUND: '배경을 지우는 중',
  EXTRACTING_STYLE: '색과 무늬를 고르는 중', GENERATING: '꾸미기 후보를 만드는 중', COMPLETED: '다 됐어요!',
  FAILED: '분석하지 못했어요', TIMEOUT: '시간이 너무 오래 걸렸어요', CANCELLED: '그만뒀어요',
};

// 분석 job error.code → 사용자에게 보일 말 (worker 가 준 message 보다 먼저)
export const ANALYSIS_ERROR = {
  IMAGE_QUALITY_TOO_LOW: '사진이 흐리거나 너무 어둡거나 밝아요. 밝은 곳에서 또렷하게 다시 찍어 주세요.',
  MULTIPLE_VEHICLES: '사진에 차가 여러 대 있어요. 한 대만 나오게 찍어 주세요.',
  VEHICLE_TOO_SMALL: '차가 너무 작게 나왔어요. 더 가까이에서 찍어 주세요.',
  NO_VEHICLE_FOUND: '사진에서 차를 찾지 못했어요. 차 옆모습이 잘 보이게 찍어 주세요.',
  VEHICLE_OCCLUDED: '차의 일부가 가려졌어요. 차 전체가 보이게 다시 찍어 주세요.',
  UNSUPPORTED_IMAGE: '이 사진 형식은 쓸 수 없어요. JPG·PNG·WebP 로 올려 주세요.',
  JOB_TIMEOUT: '분석이 너무 오래 걸려 멈췄어요. 다시 시도해 주세요.',
  WORKER_INPUT_UNAVAILABLE: '올린 사진을 읽지 못했어요. 다시 시도해 주세요.',
  WORKER_INTERNAL: '분석 중 문제가 생겼어요. 다시 시도해 주세요.',
};
const QUALITY_REASON = { blur: '사진이 흐려요.', dark: '사진이 너무 어두워요.', overexposed: '사진이 너무 밝아요.' };
// 같은 code 안에서 원인이 다르면 고칠 방법도 다르다 (worker reason)
const REASON_TEXT = {
  VEHICLE_OCCLUDED: { cropped: '차가 사진 밖으로 잘렸어요. 앞뒤 범퍼까지 다 나오게 찍어 주세요.', blocked: '차 앞을 무언가 가리고 있어요. 가리는 것 없이 찍어 주세요.' },
  UNSUPPORTED_IMAGE: {
    'too-small': '사진이 너무 작아요. 짧은 변이 256px 이상인 사진을 올려 주세요.', 'too-many-pixels': '사진 해상도가 너무 커요. 줄여서 올려 주세요.',
    'too-large': '사진 파일이 너무 커요. 10MB 이하로 올려 주세요.', 'mime-mismatch': '파일 형식이 이름과 달라요. 사진을 다시 올려 주세요.', corrupt: '사진 파일이 손상됐어요. 다시 올려 주세요.',
  },
  NO_VEHICLE_FOUND: { 'foreground-unclear': '차와 배경을 구분하지 못했어요. 배경이 단순한 곳에서 차 옆모습을 찍어 주세요.' },
};
export function analysisErrorText(job) {
  if (job?.status === 'TIMEOUT') return ANALYSIS_ERROR.JOB_TIMEOUT;
  const e = job?.error;
  if (!e) return job?.status === 'CANCELLED' ? '분석을 그만뒀어요.' : '분석하지 못했어요.';
  if (e.code === 'IMAGE_QUALITY_TOO_LOW' && QUALITY_REASON[e.reason]) return `${QUALITY_REASON[e.reason]} ${ANALYSIS_ERROR.IMAGE_QUALITY_TOO_LOW}`;
  if (REASON_TEXT[e.code]?.[e.reason]) return REASON_TEXT[e.code][e.reason];
  return ANALYSIS_ERROR[e.code] || e.message || '분석하지 못했어요.';
}
export const canRetryAnalysis = (job) => job?.status === 'TIMEOUT' || (job?.status === 'FAILED' && job.retryable === true && (job.attempt ?? 1) < CONTRACT.analysisJob.maxAttempts);

/** 분석이 끝날 때까지 지켜본다 (generationApi.watchJob 과 같은 간격 규칙). stop() 하면 null */
export function watchAnalysisJob(jobId, onTick, { maxErrors = 5, get = getAnalysisJob, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let stopped = false;
  const promise = (async () => {
    let last = null, same = 0, errors = 0;
    for (;;) {
      if (stopped) return null;
      let job = null, retryAfterSeconds;
      try { job = await get(jobId); errors = 0; }
      catch (e) {
        // 계정이 바뀐 것(SESSION_CHANGED, status 0)은 일시적 오류가 아니다: 바로 멈춰야 이전 계정의 진행 상황을 새 화면에 섞지 않는다
        const transient = e?.code !== 'SESSION_CHANGED' && (e?.status === 0 || e?.status === 429 || e?.status >= 500);
        if (!transient || ++errors > maxErrors) throw e;
        retryAfterSeconds = Number(e?.details?.retryAfterSeconds) || 2 * errors;
      }
      if (stopped) return null;
      if (job) {
        onTick?.(job);
        if (isAnalysisDone(job.status)) return job;
        const key = `${job.status}:${job.progressPercent ?? ''}`;
        same = key === last ? same + 1 : 0; last = key;
      }
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      await wait(nextPollDelay(job?.status, same, { hidden, retryAfterSeconds }));
    }
  })();
  return { promise, stop() { stopped = true; } };
}

// ---------- 합성 cache artifact ----------
/**
 * 두 면 합성 결과를 PNG 로 올리고 preset version 에 연결한다.
 * 정본은 JSON 이라 실패해도 저장은 유효하다. 대신 실패를 숨기지 않고 { side, error } 로 돌려준다.
 */
// bodyClass · realModel: 어느 차종 · 실제 차 모델 옆면 마스크로 합성했는가 (realModel null = 박스 영역)
//  다른 주민에게는 지금 차종 · 모델과 같은 cache 만 간다
export async function syncArtifacts({ customizationId, version, sides, width = 1024, height = 512, bodyClass = 'OPEN', realModel = null }, { upload = uploadImage, put = putArtifact } = {}) {
  const results = [];
  for (const [side, rgba] of Object.entries(sides)) {
    try {
      const rawRgbaSha256 = await sha256Hex(rgba);
      const png = await encodePng({ width, height, data: rgba });
      const file = await upload(new Blob([png], { type: 'image/png' }));
      const res = await put(customizationId, side, { version, fileId: file.fileId, rawRgbaSha256, bodyClass, realModel });
      results.push({ side, ok: true, rawRgbaSha256, url: res?.url ?? null });
    } catch (error) {
      results.push({ side, ok: false, error });
    }
  }
  return results;
}

// ---------- 오류 → 화면 글 ----------
const ERROR_TEXT = {
  VERSION_CONFLICT: '다른 곳에서 먼저 바뀌었어요. 최신 내용을 다시 불러와 주세요.',
  ACTIVE_CUSTOMIZATION: '지금 장착한 꾸미기는 지울 수 없어요. 다른 꾸미기를 먼저 장착해 주세요.',
  LAST_CUSTOMIZATION: '마지막 꾸미기는 지울 수 없어요.',
  PRESET_LIMIT: `꾸미기는 차 한 대에 ${CONTRACT.limits.maxPresetsPerVehicle}개까지 만들 수 있어요.`,
  INVALID_CUSTOMIZATION: '꾸미기 값이 올바르지 않아요.',
  INCOMPATIBLE_TEMPLATE: '이 차는 꾸밀 수 없어요.',
  CHASSIS_INCOMPATIBLE: '이 꾸미기는 지금 차종에 맞지 않아요.',
  RESOURCE_NOT_FOUND: '찾을 수 없어요. 목록을 새로 고쳐 주세요.',
  FILE_NOT_OWNED: '올린 그림을 찾지 못했어요. 다시 올려 주세요.',
  UNSUPPORTED_IMAGE: '이 그림은 쓸 수 없어요. PNG·JPG 로 다시 올려 주세요.',
  ANALYSIS_IN_PROGRESS: '이미 분석 중인 사진이 있어요. 끝난 뒤에 다시 해 주세요.',
  JOB_NOT_RETRYABLE: '이 분석은 다시 시도할 수 없어요. 새 사진을 올려 주세요.',
  INVALID_STATE_TRANSITION: '이미 끝난 작업이에요.',
  IDEMPOTENCY_KEY_REUSED: '같은 요청이 겹쳤어요. 다시 해 주세요.',
};
export function errorText(e) {
  if (!e) return '';
  if (e.code === 'INVALID_CUSTOMIZATION' && e.details?.path !== undefined) return `${ERROR_TEXT.INVALID_CUSTOMIZATION} (${e.details.path || '/'}: ${e.details.reason ?? ''})`;
  if (e.code === 'CHASSIS_INCOMPATIBLE' && e.message) return e.message; // 서버가 이유까지 적어 줌 ("경차에는 스티커 2번이 창문에 가려져요.")
  return ERROR_TEXT[e.code] || e.message || '문제가 생겼어요. 잠시 뒤에 다시 해 주세요.';
}

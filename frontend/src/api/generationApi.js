// ============================================================
//  내 차 만들기 (MVP 3) — 그림 한 장 또는 앞+옆 두 장 → AI 3D 자동차
//  흐름: presign → Object Storage 에 직접 올림 → finalize → 생성 작업 → (폴링) → 저장
//  - 그림 바이트는 백엔드를 거치지 않고 스토리지로 바로 간다 (서버 메모리·대역폭을 안 씀)
//  - 생성 접수에 서버가 정한 비용이 든다(실패·취소면 자동 환불). 저장(save)은 따로 결제한다
// ============================================================
import { call, newKey } from './v1.js';
import { nextPollDelay } from './pollPolicy.js';
import { sha256Hex } from '../lib/secureCrypto.js';
import { gaEvent, gaOnSuccess } from '../lib/ga.js';
import { modeParams } from '../vehicle/generationModes.js';

export { nextPollDelay };

// 작업 상태 → 화면 글자 (차 만들기 창 · 작업실이 같이 씀)
export const JOB_LABEL = {
  QUEUED: '차례를 기다리는 중', PREPROCESSING: '그림을 다듬는 중', GENERATING: '3D 로 만드는 중',
  STYLING: '색을 입히는 중', OPTIMIZING: '가볍게 다듬는 중', VALIDATING: '검사하는 중',
  SUCCEEDED: '다 만들었어요!', FAILED: '만들지 못했어요', TIMEOUT: '시간이 너무 오래 걸렸어요', CANCELLED: '그만뒀어요',
};

// 작업이 끝났다고 볼 수 있는 상태들
const DONE = new Set(['SUCCEEDED', 'FAILED', 'TIMEOUT', 'CANCELLED']);
export const isDone = (status) => DONE.has(status);

export const sha256 = sha256Hex; // IP 로 접속한 http 에서도 됨 (secureCrypto)

/**
 * 그림 한 장을 올리고 fileId 를 받는다.
 *
 * 세 걸음인 이유: 서버는 "올려도 된다"는 서명만 주고(1), 바이트는 클라이언트가 스토리지로
 * 직접 보내고(2), 다 올라간 뒤에 서버가 실제 파일을 확인한다(3). 서버가 바이트를 들고
 * 있지 않아서 큰 그림을 올려도 서버 메모리가 늘지 않는다.
 */
export async function uploadImage(blob, onStep) {
  const buf = await blob.arrayBuffer();
  onStep?.('presign');
  const ticket = await call('POST', '/uploads/presign', {
    mimeType: blob.type || 'image/png',
    sizeBytes: buf.byteLength,
    checksum: await sha256(buf),
  });

  onStep?.('upload');
  const put = await fetch(ticket.uploadUrl, { method: ticket.method, headers: ticket.requiredHeaders, body: buf });
  if (!put.ok) throw new Error(`그림을 올리지 못했어요 (${put.status})`);

  onStep?.('finalize');
  const file = await call('POST', `/uploads/${ticket.fileId}/finalize`);
  return { fileId: ticket.fileId, ...file };
}

// 기존 한 장 호출도 유지한다. 여러 장이면 FRONT + RIGHT 등의 입력을 한 작업으로 접수한다.
// 코인이 빠지는 요청이라 키가 필요하다. 같은 키로 다시 보내면 한 번만 빠진다
// mode: AI 자동차 2단계 베타 모드(GAME_DESIGN · REALISTIC_PHOTO). 없으면 보내지 않는다 (서버가 LEGACY 로 둠)
export function createJob(source, key = newKey(), mode, sameSubjectConfirmed) {
  const inputs = Array.isArray(source) ? source.map(({ fileId, viewRole }) => ({ fileId, viewRole })) : [{ fileId: source, viewRole: 'FRONT' }];
  const body = mode ? { inputs, mode } : { inputs };
  if (sameSubjectConfirmed !== undefined) body.sameSubjectConfirmed = sameSubjectConfirmed;
  return gaOnSuccess(call('POST', '/generation-jobs', body, key),
    (r) => gaEvent('car_generation_start', modeParams(r?.mode ?? mode), `car_generation_start:${r?.jobId || key}`));
}

export const getJob = (jobId) => call('GET', `/generation-jobs/${jobId}`);
// 차고를 다시 열 때 이어서 볼 내 작업. 없으면 204 → null (jobId 는 브라우저에 두지 않는다)
export const recoverJob = () => call('GET', '/generation-jobs/recoverable');
export const cancelJob = (jobId) => call('POST', `/generation-jobs/${jobId}/cancel`);
export const retryJob = (jobId) => call('POST', `/generation-jobs/${jobId}/retry`);

// 작업 ID를 기본 재시도 키로 사용: 응답 유실·후속 등록 실패 뒤에도 저장 결과를 이어 받는다
export const saveJob = (jobId, key = jobId) => call('POST', `/generation-jobs/${jobId}/save`, undefined, key, 15000);

/** 끝날 때까지 지켜본다. 일시적인 네트워크·서버 오류는 몇 번까지 참고 다시 묻는다. */
export function watchJob(jobId, onTick, { maxErrors = 5, get = getJob, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let stopped = false;
  const promise = (async () => {
    let last = null, same = 0, errors = 0;
    for (;;) {
      if (stopped) return null;
      let job = null, retryAfterSeconds;
      try {
        job = await get(jobId);
        errors = 0;
      } catch (e) {
        // 404·401 처럼 다시 물어도 안 바뀌는 오류는 바로 넘긴다
        //  계정이 바뀐 것(SESSION_CHANGED, status 0)도 일시적이 아니다: 이전 계정의 생성 진행을 새 화면에 섞지 않게 바로 멈춘다
        const transient = e?.code !== 'SESSION_CHANGED' && (e?.status === 0 || e?.status === 429 || e?.status >= 500);
        if (!transient || ++errors > maxErrors) throw e;
        retryAfterSeconds = Number(e?.details?.retryAfterSeconds) || 2 * errors;
      }
      if (job) {
        onTick?.(job);
        if (isDone(job.status)) {
          if (job.status === 'SUCCEEDED') gaEvent('car_generation_success', modeParams(job.mode), `car_generation_end:${jobId}`);
          else gaEvent('car_generation_fail', { result: job.status.toLowerCase(), ...modeParams(job.mode) }, `car_generation_end:${jobId}`);
          return job;
        }
        const key = `${job.status}:${job.progressPercent ?? ''}`;
        same = key === last ? same + 1 : 0;
        last = key;
      }
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      await wait(nextPollDelay(job?.status, same, { hidden, retryAfterSeconds }));
    }
  })();
  return { promise, stop() { stopped = true; } };
}

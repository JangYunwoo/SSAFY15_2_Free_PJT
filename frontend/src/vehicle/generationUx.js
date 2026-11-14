// ============================================================
//  AI 자동차 만들기 화면 문구 · 단계 (서버 작업 상세 → 사용자에게 보여 줄 것)
//  - 진행은 서버 상태(status) · 서버 진행률(progressPercent)만 쓴다. 꾸며 낸 진행률은 없다
//  - 내부 이름(모델 · worker · GLB · 품질 검사 코드)은 보여 주지 않는다. worker 문구 뒤 [기술 설명]도 뗀다
//  - 실패는 "그림을 고치면 되는 것"(입력)과 "서버 사정"(시스템)을 나눠 다음 행동을 알려 준다
//  - 환불은 서버 정산 기록(charge)이 REFUNDED 일 때만 "돌려드렸어요". 아직이면 "돌려드리는 중"
// ============================================================

// 사용자에게 보이는 5단계 (서버 상태 → 단계 번호 1~5)
export const STEPS = ['이미지 확인 중', '자동차 만드는 중', '크기와 방향 맞추는 중', '안전 검사 중', '미리보기 준비 중'];
const STEP_OF = { QUEUED: 1, PREPROCESSING: 1, GENERATING: 2, STYLING: 3, OPTIMIZING: 3, VALIDATING: 4, SUCCEEDED: 5 };
export const SLOW_AFTER_MS = 120_000;   // 이보다 오래 걸리면 "오래 걸리고 있어요"

// 만들기 전 안내
export const AI_RULES = {
  formats: 'PNG · JPEG · WebP',
  good: ['자동차 한 대만 크게', '옆에서 본 모습', '밝은 곳 · 단순한 배경'],
  avoid: ['자동차가 두 대 이상', '흐리거나 어두운 사진', '자동차가 작거나 일부가 가려진 사진'],
};
export const GAME_AI_RULES = {
  good: ['탈것 하나의 핵심 윤곽과 특징을 크게', '주요 색과 선이 구분되는 단순한 배경', '고양이 버스·물고기·로봇 등 원하는 형태'],
  avoid: ['서로 다른 탈것을 한 입력으로 혼합', '핵심 형태가 잘리거나 보이지 않는 입력'],
};
export const refundRule = (cost) => (cost > 0
  ? `만들기를 누르면 ${cost.toLocaleString()} 냥을 먼저 써요. 제작에 실패하거나 취소하면 모두 돌려드려요.`
  : '지금은 무료로 만들 수 있어요.');

/** 진행 화면: 지금 단계 · 대기 여부 · 서버 진행률 */
export function progressView(job) {
  const step = STEP_OF[job?.status] ?? 1;
  return {
    step,
    steps: STEPS.map((label, i) => ({ label, state: i + 1 < step ? 'done' : i + 1 === step ? 'now' : 'todo' })),
    waiting: job?.status === 'QUEUED',
    percent: Number.isFinite(job?.progressPercent) ? Math.max(0, Math.min(100, job.progressPercent)) : null,
  };
}

/** 지금 취소할 수 있는지와 그 결과 */
export function cancelView(job) {
  if (!job || job.cancelRequested) return { can: false, text: job?.cancelRequested ? '취소를 요청했어요. 지금 단계가 끝나면 멈추고 냥을 돌려드려요.' : '' };
  if (job.status === 'QUEUED') return { can: true, text: '지금 취소하면 바로 멈추고 쓴 냥을 모두 돌려드려요.' };
  if (job.status === 'VALIDATING') return { can: false, text: '거의 다 됐어요. 지금은 취소할 수 없어요.' };
  return { can: true, text: '취소하면 지금 단계가 끝난 뒤 멈추고 쓴 냥을 돌려드려요.' };
}

/** 진행 중 알림: 서버가 자동으로 다시 시도하는 중 · 오래 걸림 */
export function progressNotes(job, now = Date.now()) {
  const notes = [];
  if ((job?.attemptCount ?? 0) > 1) notes.push('자동차 제작 서버가 잠시 쉬고 있어요. 자동으로 다시 시도할게요.');
  const since = Date.parse(job?.createdAt ?? '');
  if (Number.isFinite(since) && now - since > SLOW_AFTER_MS) notes.push('제작 시간이 오래 걸리고 있어요. 잠시 뒤 다시 확인해 주세요.');
  return notes;
}

// 그림 · 사진을 고치면 되는 실패 (서버가 다시 해도 같은 결과)
const INPUT_TEXT = {
  IMAGE_QUALITY_TOO_LOW: '사진이 너무 흐려요. 밝은 곳에서 자동차 전체가 보이게 다시 찍어 주세요.',
  MULTIPLE_VEHICLES: '자동차가 두 대 이상 보여요. 한 대만 보이게 잘라 주세요.',
  VEHICLE_TOO_SMALL: '자동차가 너무 작게 보여요. 화면에 크게 나오게 찍어 주세요.',
  INPUT_UNSUPPORTED_FORMAT: '지원하지 않는 이미지예요. PNG, JPEG 또는 WebP를 사용해 주세요.',
  INPUT_MIME_MISMATCH: '지원하지 않는 이미지예요. PNG, JPEG 또는 WebP를 사용해 주세요.',
  INPUT_IMAGE_CORRUPT: '이미지 파일이 손상됐어요. 다른 파일로 다시 올려 주세요.',
  INPUT_DRAWING_EMPTY: '그림에서 자동차를 찾지 못했어요. 흰 바탕에 자동차 옆모습을 크게 그려 주세요.',
  INPUT_RESOLUTION_TOO_SMALL: '그림이 너무 작아요. 더 크게 그리거나 큰 사진을 올려 주세요.',
  INPUT_VIEW_MISMATCH: '정면과 옆면이 같은 자동차 같지 않거나 잘렸어요. 같은 차의 정면 · 옆면 전체가 보이게 다시 올려 주세요.',
  INPUT_BACKGROUND_REMOVAL_FAILED: '사진 배경을 분리하지 못했어요. 배경과 차량이 구분되는 사진을 사용해 주세요.',
  INPUT_PHOTO_SUBJECT_TOO_SMALL: '차량이 충분히 보이지 않아요. 더 크고 선명한 사진을 사용해 주세요.',
  INPUT_PHOTO_EDGE_CONTACT: '피사체가 테두리에 걸려 전체 모습을 확인하기 어려워요. 여백을 두고 촬영해 주세요.',
  INPUT_PHOTO_COLOR_UNAVAILABLE: '사진 색을 적용할 표면을 확인하지 못했어요. 다른 사진을 사용해 주세요.',
  INPUT_COLOR_PROFILE_INVALID: '사진 색상 프로필을 읽지 못했어요. sRGB 사진으로 다시 저장해 주세요.',
};
const INPUT_PREFIX = 'INPUT_';
// 같은 그림으로 다시 해도 같은 결과라 다른 그림을 권하는 실패 (만든 모양이 규격에 안 맞음)
const SHAPE_CODES = new Set(['MESH_INVALID', 'MESH_CONVENTION_VIOLATION', 'OUTPUT_MESH_MISSING', 'OUTPUT_BOUNDS_INVALID', 'OUTPUT_TOO_LARGE', 'VEHICLE_TEMPLATE_FAILED']);

/** worker 문구의 사용자 부분만 (뒤 [기술 설명] · 영어 진단은 뗀다) */
export function plainMessage(text) {
  if (!text) return '';
  const head = String(text).split(/\s*[[(]/)[0].trim();
  return /[가-힣]/.test(head) ? head : '';
}

/** 환불 상태: 서버 정산 기록 기준 */
export function refundView(job) {
  const c = job?.charge;
  if (!c || !(c.amount > 0)) return null;
  if (c.status === 'REFUNDED') return { done: true, amount: c.amount, text: `사용한 ${c.amount.toLocaleString()} 냥을 돌려드렸어요.` };
  if (c.status === 'HELD') return { done: false, amount: c.amount, text: `${c.amount.toLocaleString()} 냥을 돌려드리는 중이에요. 잠시 뒤 다시 확인해 주세요.` };
  return null; // CAPTURED: 성공 작업 — 환불 없음
}

/**
 * 끝난 작업(실패 · 시간 초과 · 취소) 화면.
 * kind: 'input' 그림을 고치면 됨 · 'shape' 다른 그림 권함 · 'system' 서버 사정(자동 재시도를 다 썼음) · 'timeout' · 'cancelled'
 */
export function failureView(job) {
  const code = job?.errorCode ?? '', refund = refundView(job);
  if (job?.status === 'CANCELLED') return { kind: 'cancelled', title: '만들기를 취소했어요.', hint: '', refund, canRetry: false };
  if (job?.status === 'TIMEOUT' || code === 'JOB_TIMEOUT') {
    return { kind: 'timeout', title: '제작 시간이 너무 오래 걸려 멈췄어요.', hint: '잠시 뒤 다시 만들어 보세요.', refund, canRetry: true };
  }
  if (INPUT_TEXT[code] || code.startsWith(INPUT_PREFIX)) {
    return { kind: 'input', title: INPUT_TEXT[code] ?? (plainMessage(job.errorMessage) || '그림을 읽지 못했어요. 다른 그림으로 다시 올려 주세요.'), hint: '그림을 고친 뒤 다시 만들어 주세요.', refund, canRetry: false };
  }
  if (SHAPE_CODES.has(code)) {
    return { kind: 'shape', title: '이 그림으로는 자동차 모양을 만들지 못했어요.', hint: '자동차 옆모습을 더 크고 또렷하게 그려서 다시 해 보세요.', refund, canRetry: false };
  }
  return { kind: 'system', title: refund?.done ? '제작에 실패해 사용한 냥을 돌려드렸어요.' : '제작에 실패했어요.', hint: '자동차 제작 서버 사정이에요. 잠시 뒤 다시 시도해 주세요.', refund, canRetry: true };
}

/** 다 만든 뒤: 원본 그림 · 기본 차체를 썼는지 · 크기 */
export function resultView(job) {
  const g = job?.artifact?.validationReport?.generation ?? {};
  const template = g.fallbackUsed === true || g.bodySource === 'template';
  return {
    original: job?.inputs?.find((i) => i.viewRole === 'FRONT')?.previewUrl ?? job?.inputs?.[0]?.previewUrl ?? null,
    template,
    templateNote: template ? '안정적인 기본 차체에 그림을 적용했어요.' : '',
    photoNote: job?.mode !== 'REALISTIC_PHOTO' ? ''
      : g.materialMode === 'hunyuan-paint-albedo-v1'
        ? '색상 texture 합성 경로입니다. 금속성·거칠기와 보이지 않는 면의 정확한 복원은 보장하지 않습니다.'
        : g.materialMode === 'vertex-color-projection-v2'
          ? '사진 색 투영 경로입니다. 별도 texture 합성이나 원본 재질 복원은 사용하지 않았습니다.'
          : '이 사진 결과에 적용된 색·texture 처리 경로는 확인되지 않았습니다.',
    size: job?.artifact ? { length: job.artifact.lengthM, width: job.artifact.widthM, height: job.artifact.heightM } : null,
  };
}

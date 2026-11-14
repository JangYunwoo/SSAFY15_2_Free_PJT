import { i18n } from '../i18n.js';

// 두 판 모두 먼저 확인하고 캡처한다. 한쪽이 비어 있으면 업로드·유료 접수를 시작하지 않는다.
// photoOnly: 실제 자동차(사진) 모드 — 그림판은 쓰지 않고 올린 사진만 받는다
export async function captureVehicleDrawings(view, { board, upload, sideBoard, sideUpload, photoOnly = false }) {
  const sources = [{ slot: 'front', board: photoOnly ? null : board, upload, viewRole: 'FRONT' }];
  // 왼쪽을 바라보는 옆그림은 차량의 오른쪽 면이다 (Worker: RIGHT → Hunyuan left).
  if (view === 'both') sources.push({ slot: 'side', board: photoOnly ? null : sideBoard, upload: sideUpload, viewRole: 'RIGHT' });
  for (const source of sources) {
    if (!source.upload && (!source.board || source.board.isEmpty())) {
      const error = new Error(photoOnly
        ? i18n.t(view === 'both' ? 'aiModePhotoBothRequired' : 'aiModePhotoRequired')
        : view === 'both' ? '앞모습과 옆모습을 둘 다 그리거나 올려 주세요.' : '먼저 자동차를 그리거나 그림을 올려 주세요.');
      error.slot = source.slot;
      throw error;
    }
  }
  return Promise.all(sources.map(async source => ({
    slot: source.slot, viewRole: source.viewRole,
    blob: source.upload?.blob ?? await source.board.toBlob(),
    tooSmall: !source.upload && !!source.board.measure?.().tooSmall,
  })));
}

// AI Worker는 한 장을 옆모습으로 처리한다. 정면 단독은 브라우저 3D 생성에서 지원한다.
export const supportsAiDrawing = view => view === 'side' || view === 'both';

// 모든 원본 업로드가 끝난 뒤에만 하나의 유료 생성 작업을 접수한다.
export async function submitVehicleDrawings(drawings, { upload, create, onStep, isCurrent = () => true }) {
  const checkSession = () => {
    if (!isCurrent()) throw Object.assign(new Error('계정이 바뀌었어요. 현재 계정에서 다시 시도해 주세요.'), { code: 'SESSION_CHANGED' });
  };
  const inputs = [];
  for (const drawing of drawings) {
    checkSession();
    const file = drawing.fileId ? { fileId: drawing.fileId } : await upload(drawing.blob, step => onStep?.(drawing, step));
    inputs.push({ fileId: file.fileId, viewRole: drawing.viewRole });
  }
  checkSession();
  return create(inputs);
}

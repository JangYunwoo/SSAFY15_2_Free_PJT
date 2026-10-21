// ============================================================
//  그림 파일 올리기 검사 (브라우저에서 먼저 막는다. 서버 저장은 업로드 API 가 다시 검사)
//  - 확장자·MIME 은 믿지 않고 앞 바이트(매직 바이트)로 PNG · JPEG · WebP 만 받는다 (SVG·GIF·HTML 거절)
//  - 크기 12MB · 픽셀 1,600만 상한은 서버 업로드 정책(app.upload)과 같다. 너무 작은 그림(64px 미만)도 거절
// ============================================================

export const MAX_BYTES = 12 * 1024 * 1024;
export const MAX_PIXELS = 16_000_000;
export const MIN_SIDE = 64;
export const ACCEPT = 'image/png,image/jpeg,image/webp';

export const UPLOAD_ERRORS = {
  empty: '빈 파일이에요. 다른 그림을 골라 주세요.',
  'too-big': '파일이 너무 커요. 12MB 이하 그림을 골라 주세요.',
  type: 'PNG · JPG · WebP 그림만 올릴 수 있어요.',
  'too-small': '그림이 너무 작아요. 가로·세로 64픽셀 이상으로 올려 주세요.',
  'too-many-pixels': '그림 해상도가 너무 커요. 4000×4000 이하로 줄여 주세요.',
  decode: '그림을 읽지 못했어요. 파일이 깨졌는지 확인해 주세요.',
};

/** 앞 바이트로 실제 형식 판정 → 'image/png' | 'image/jpeg' | 'image/webp' | null */
export function sniffImageType(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/** 파일 머리 검사 (디코드 전). { ok, type } 또는 { ok:false, code } */
export async function checkImageFile(file) {
  if (!file || !file.size) return { ok: false, code: 'empty' };
  if (file.size > MAX_BYTES) return { ok: false, code: 'too-big' };
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const type = sniffImageType(head);
  if (!type) return { ok: false, code: 'type' };
  return { ok: true, type };
}

/** 디코드한 크기 검사 */
export function checkDimensions(width, height) {
  if (!(width >= MIN_SIDE && height >= MIN_SIDE)) return { ok: false, code: 'too-small' };
  if (width * height > MAX_PIXELS) return { ok: false, code: 'too-many-pixels' };
  return { ok: true };
}

/**
 * 브라우저: 파일/Blob → ImageData (긴 변 maxSide 로 줄여서). 검사에 걸리면 { ok:false, code }
 * createImageBitmap 은 이미지 디코더라 스크립트가 들어간 파일(SVG 등)은 애초에 위에서 거절된다
 */
export async function readImage(blob, { maxSide = 1024, checked = null } = {}) {
  const head = checked ?? await checkImageFile(blob);
  if (!head.ok) return head;
  let bmp;
  try { bmp = await createImageBitmap(blob); } catch { return { ok: false, code: 'decode' }; }
  const dims = checkDimensions(bmp.width, bmp.height);
  if (!dims.ok) { bmp.close?.(); return dims; }
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const img = ctx.getImageData(0, 0, w, h);
  return { ok: true, type: head.type, image: { width: w, height: h, data: img.data } };
}

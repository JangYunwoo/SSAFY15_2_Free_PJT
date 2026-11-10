// ============================================================
//  브라우저 그림 파일 다루기 (꾸미기 편집기 전용, DOM 필요)
//  - 사용자 decal: 어떤 그림이든(WebP 포함) canvas 로 PNG 로 바꿔 올린다. 긴 변 1024 이하, 2 MiB 이하
//    (서버도 다시 디코드·정규화하지만, 계약상 decal 업로드는 PNG/JPEG 만 받는다)
//  - 사진 분석: JPG·PNG·WebP 원본 그대로 (서버 worker 가 EXIF 방향까지 본다)
// ============================================================
import { CONTRACT } from '../../vehicle/schema.js';
import { i18n } from '../../i18n.js';

const D = CONTRACT.limits.decalUpload, PHOTO = CONTRACT.limits.photoAnalysis;
const err = (message) => Object.assign(new Error(message), { code: 'UNSUPPORTED_IMAGE' });

async function bitmapOf(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file); } catch { /* 아래 <img> 로 한 번 더 */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch { throw err(i18n.t('vehicleImageReadFailed')); }
  finally { URL.revokeObjectURL(url); }
}

const toBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(err(i18n.t('vehicleImagePngFailed')))), 'image/png'));

/** 아무 그림 파일 → 올릴 PNG Blob (+ 크기). 너무 작으면 거절, 크면 비율대로 줄임 */
export async function decalPngFromFile(file) {
  if (!/^image\//.test(file.type || '')) throw err(i18n.t('vehicleImageOnly'));
  const bmp = await bitmapOf(file);
  const w0 = bmp.width ?? bmp.naturalWidth, h0 = bmp.height ?? bmp.naturalHeight;
  if (Math.min(w0, h0) < D.minSidePx) throw err(i18n.t('vehicleImageTooSmall', { px: D.minSidePx }));
  let scale = Math.min(1, D.maxSidePx / Math.max(w0, h0));
  for (let tries = 0; tries < 6; tries++) {
    const w = Math.max(D.minSidePx, Math.round(w0 * scale)), h = Math.max(D.minSidePx, Math.round(h0 * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    const blob = await toBlob(c);
    if (blob.size <= D.maxBytes) { bmp.close?.(); return { blob, width: w, height: h }; }
    scale *= 0.75; // PNG 가 2 MiB 를 넘으면 조금씩 줄여 다시
  }
  bmp.close?.();
  throw err(i18n.t('vehicleImageTooLarge'));
}

const EXTENSIONS = { 'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/webp': ['webp'] };
// 서버 업로드 finalize 의 화소 상한 (application.yml app.generation.max-image-pixels) — 계약 maxPixels 보다 작아 이 값이 먼저 막는다
export const UPLOAD_MAX_PIXELS = 16_000_000;

/**
 * 사진 분석에 올릴 파일의 문제 (없으면 null) — 올리기 전에 형식 · 확장자 · 파일 크기 · 해상도 · 화소 수를 본다.
 * 서버(접수) · worker 도 같은 계약 값으로 다시 본다. { type, name, size, width?, height? }
 */
export function photoProblem({ type, name = '', size, width, height }) {
  if (!PHOTO.mimeTypes.includes(type)) return { reason: 'unsupported-format', text: i18n.t('vehiclePhotoFormat') };
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
  if (ext && !EXTENSIONS[type].includes(ext)) return { reason: 'mime-mismatch', text: i18n.t('vehiclePhotoMime', { ext }) };
  if (size > PHOTO.maxBytes) return { reason: 'too-large', text: i18n.t('vehiclePhotoTooLarge', { mb: Math.round(PHOTO.maxBytes / 1048576) }) };
  if (width != null && height != null) {
    if (Math.min(width, height) < PHOTO.minSidePx) return { reason: 'too-small', text: i18n.t('vehiclePhotoTooSmall', { px: PHOTO.minSidePx, width, height }) };
    if (width * height > Math.min(PHOTO.maxPixels, UPLOAD_MAX_PIXELS)) return { reason: 'too-many-pixels', text: i18n.t('vehiclePhotoTooManyPixels') };
  }
  return null;
}

/** 사진 분석에 올릴 파일 검사 (형식 · 확장자 · 크기 · 해상도). 그림을 읽어 실제 가로 · 세로를 잰다 */
export async function checkPhoto(file) {
  const first = photoProblem({ type: file.type, name: file.name, size: file.size });
  if (first) throw err(first.text);
  const bmp = await bitmapOf(file);
  const width = bmp.width ?? bmp.naturalWidth, height = bmp.height ?? bmp.naturalHeight;
  bmp.close?.();
  const second = photoProblem({ type: file.type, name: file.name, size: file.size, width, height });
  if (second) throw err(second.text);
  return file;
}

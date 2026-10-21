// ============================================================
//  브라우저 그림 파일 다루기 (꾸미기 편집기 전용, DOM 필요)
//  - 사용자 decal: 어떤 그림이든(WebP 포함) canvas 로 PNG 로 바꿔 올린다. 긴 변 1024 이하, 2 MiB 이하
//    (서버도 다시 디코드·정규화하지만, 계약상 decal 업로드는 PNG/JPEG 만 받는다)
//  - 사진 분석: JPG·PNG·WebP 원본 그대로 (서버 worker 가 EXIF 방향까지 본다)
// ============================================================
import { CONTRACT } from '../../vehicle/schema.js';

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
  } catch { throw err('그림을 읽지 못했어요. PNG·JPG·WebP 그림을 골라 주세요.'); }
  finally { URL.revokeObjectURL(url); }
}

const toBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(err('그림을 PNG 로 바꾸지 못했어요.'))), 'image/png'));

/** 아무 그림 파일 → 올릴 PNG Blob (+ 크기). 너무 작으면 거절, 크면 비율대로 줄임 */
export async function decalPngFromFile(file) {
  if (!/^image\//.test(file.type || '')) throw err('그림 파일만 올릴 수 있어요.');
  const bmp = await bitmapOf(file);
  const w0 = bmp.width ?? bmp.naturalWidth, h0 = bmp.height ?? bmp.naturalHeight;
  if (Math.min(w0, h0) < D.minSidePx) throw err(`그림이 너무 작아요. 가로·세로 ${D.minSidePx}px 이상이어야 해요.`);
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
  throw err('그림이 너무 커요. 더 단순한 그림을 골라 주세요.');
}

/** 사진 분석에 올릴 파일 검사 (형식·크기). 해상도는 서버·worker 가 본다 */
export function checkPhoto(file) {
  if (!PHOTO.mimeTypes.includes(file.type)) throw err('JPG·PNG·WebP 사진만 분석할 수 있어요.');
  if (file.size > PHOTO.maxBytes) throw err(`사진이 너무 커요. ${Math.round(PHOTO.maxBytes / 1048576)}MB 이하로 올려 주세요.`);
  return file;
}

// 저장된 그린 탈것(서버 응답) → 꾸민 model. 스티커 이미지 · 원본 그림 복구까지 (meshDoc.modelFromSaved 의 실패 복구 사다리)
import { readImage } from './imageInput.js';
import { modelFromSaved } from './meshDoc.js';
import { sharedStickers } from './stickers.js';

export async function loadSavedModel(saved) {
  const stock = await sharedStickers().catch(() => undefined);
  const fetchImage = (url) => (url ? async () => {
    const res = await fetch(url);
    const r = await readImage(await res.blob());
    if (!r.ok) throw new Error(r.code);
    return r.image;
  } : null);
  const out = await modelFromSaved(saved, { loadSource: fetchImage(saved.sourceUrl), loadSide: fetchImage(saved.sideSourceUrl), stock });
  out.model.saved = saved;
  return out;
}

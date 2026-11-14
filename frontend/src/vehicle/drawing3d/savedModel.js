// 저장된 그린 탈것(서버 응답) → 꾸민 model. 스티커 이미지 · 원본 그림 복구까지 (meshDoc.modelFromSaved 의 실패 복구 사다리)
import { readImage } from './imageInput.js';
import { modelFromSaved } from './meshDoc.js';
import { sharedStickers } from './stickers.js';

// symmetric: 차고 차 · 탈것은 true (앞모습 · 앞+옆 몸 좌우 대칭). 보트는 넘기지 않는다
export async function loadSavedModel(saved, { symmetric = false } = {}) {
  const stock = await sharedStickers().catch(() => undefined);
  const fetchImage = (url) => (url ? async () => {
    const res = await fetch(url);
    const r = await readImage(await res.blob());
    if (!r.ok) throw new Error(r.code);
    return r.image;
  } : null);
  const out = await modelFromSaved(saved, { loadSource: fetchImage(saved.sourceUrl), loadSide: fetchImage(saved.sideSourceUrl), stock, symmetric });
  out.model.saved = saved;
  return out;
}

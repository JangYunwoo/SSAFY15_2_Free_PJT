import { useEffect, useState } from 'react';
import { readDrawings } from '../game/drawingDesigns.js';
import { cardGlb } from '../game/designGlb.js';

// ✂️ 헤어살롱 '내 작품': 미용실에서 그려 보관한 헤어(머리 겉면 그림)를 거래소 작품으로 올리기
//  올리면 판매하지 않는 내 작품(초안)으로 담기고, 아래 '판매로 올리기 (검수 요청)'로 팔 수 있음
const PREVIEW_MAX = 524288; // 서버 미리보기 한도 (512KB PNG)

const pngBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('그림을 PNG로 바꾸지 못했어요.'))), 'image/png'));
// 보관한 그림(data URL) → 서버 한도 안의 PNG (크면 반씩 줄임 · 머리 겉면 UV 는 비율이 같아 그대로 맞음)
async function previewPng(art) {
  const original = await (await fetch(art)).blob();
  if (original.size <= PREVIEW_MAX) return original;
  const image = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('그림을 읽지 못했어요.')); i.src = art; });
  for (let size = Math.min(image.width, 512) / 2; size >= 64; size /= 2) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(image, 0, 0, size, size);
    const blob = await pngBlob(canvas);
    if (blob.size <= PREVIEW_MAX) return blob;
  }
  throw new Error('그림이 너무 커서 올리지 못했어요.');
}

export default function HairMarketUpload({ client, player, templates, blocked, act }) {
  const [drawings, setDrawings] = useState(null);
  useEffect(() => {
    let live = true;
    readDrawings(player).then((list) => { if (live) setDrawings(list.filter((d) => d.kind === 'hair' && d.paintMode === 'surface' && d.hairStyle)); })
      .catch(() => { if (live) setDrawings([]); });
    return () => { live = false; };
  }, [player]);
  const bounds = templates.find((t) => t.id === 'hair-v1')?.rules?.bounds;
  const upload = (d) => act(async () => {
    if (!bounds) throw new Error('헤어 작품 템플릿을 불러오지 못했어요. 새로고침해 주세요.');
    const preview = await previewPng(d.art);
    const file = new Blob([cardGlb(new Uint8Array(await preview.arrayBuffer()), bounds)], { type: 'model/gltf-binary' });
    await client.register({ title: d.name.trim().slice(0, 100), templateId: 'hair-v1', file, preview, hairStyle: d.hairStyle }, { submit: false });
  }, `'${d.name}'을(를) 내 작품에 담았어요. 아래에서 '판매로 올리기'를 누르면 검수 뒤에 팔 수 있어요.`);
  return <section className="market-hair-upload">
    <h3>보관한 헤어 그림 올리기</h3>
    {drawings === null ? <p role="status">보관한 그림을 불러오는 중…</p>
      : drawings.length ? <div className="item-grid">{drawings.map((d) => <article key={d.id} className="item-card">
        <img src={d.art} alt="" style={{ width: 64 }} /><b>{d.name}</b>
        <button type="button" className="btn green" disabled={blocked} onClick={() => upload(d)}>거래소 작품으로 올리기</button>
      </article>)}</div>
      : <p>아직 보관한 헤어 그림이 없어요. 위의 '새 헤어 그림 그리기'로 그려 보관해 주세요.</p>}
  </section>;
}

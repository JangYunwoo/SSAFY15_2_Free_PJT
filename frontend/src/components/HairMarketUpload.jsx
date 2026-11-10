import { useEffect, useState } from 'react';
import { readDrawings } from '../game/drawingDesigns.js';
import { cardGlb } from '../game/designGlb.js';
import { i18n, useI18n } from '../i18n.js';

// ✂️ 미용실 '내 작품': 미용실에서 그려 보관한 헤어(머리 겉면 그림)를 거래소 작품으로 올리기
//  올리면 판매하지 않는 내 작품(초안)으로 담기고, 아래 '판매로 올리기 (검수 요청)'로 팔 수 있음
const PREVIEW_MAX = 524288; // 서버 미리보기 한도 (512KB PNG)

const pngBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(i18n.t('hairPngFailed')))), 'image/png'));
// 보관한 그림(data URL) → 서버 한도 안의 PNG (크면 반씩 줄임 · 머리 겉면 UV 는 비율이 같아 그대로 맞음)
async function previewPng(art) {
  const original = await (await fetch(art)).blob();
  if (original.size <= PREVIEW_MAX) return original;
  const image = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error(i18n.t('hairReadFailed'))); i.src = art; });
  for (let size = Math.min(image.width, 512) / 2; size >= 64; size /= 2) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(image, 0, 0, size, size);
    const blob = await pngBlob(canvas);
    if (blob.size <= PREVIEW_MAX) return blob;
  }
  throw new Error(i18n.t('hairTooBig'));
}

export default function HairMarketUpload({ client, player, templates, blocked, act }) {
  const { t } = useI18n();
  const [drawings, setDrawings] = useState(null);
  useEffect(() => {
    let live = true;
    readDrawings(player).then((list) => { if (live) setDrawings(list.filter((d) => d.kind === 'hair' && d.paintMode === 'surface' && d.hairStyle)); })
      .catch(() => { if (live) setDrawings([]); });
    return () => { live = false; };
  }, [player]);
  const bounds = templates.find((t) => t.id === 'hair-v1')?.rules?.bounds;
  const upload = (d) => act(async () => {
    if (!bounds) throw new Error(t('hairTemplateMissing'));
    const preview = await previewPng(d.art);
    const file = new Blob([cardGlb(new Uint8Array(await preview.arrayBuffer()), bounds)], { type: 'model/gltf-binary' });
    await client.register({ title: d.name.trim().slice(0, 100), templateId: 'hair-v1', file, preview, hairStyle: d.hairStyle }, { submit: false });
  }, t('hairUploaded', { name: d.name }));
  return <section className="market-hair-upload">
    <h3>{t('hairUploadTitle')}</h3>
    {drawings === null ? <p role="status">{t('hairLoading')}</p>
      : drawings.length ? <div className="item-grid">{drawings.map((d) => <article key={d.id} className="item-card">
        <img src={d.art} alt="" style={{ width: 64 }} /><b>{d.name}</b>
        <button type="button" className="btn green" disabled={blocked} onClick={() => upload(d)}>{t('hairUploadButton')}</button>
      </article>)}</div>
      : <p>{t('hairEmpty')}</p>}
  </section>;
}

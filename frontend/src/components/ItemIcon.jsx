import { useEffect, useState } from 'react';
import { itemIcon, itemIconReady } from '../game/itemIcons.js';

// 꾸미기 아이템 아이콘: 3D 모델을 찍은 그림 (처음 그릴 때 한 번 찍고 다시 씀) · 못 찍으면 fallback 이모지
export default function ItemIcon({ id, fallback = '✨' }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    // 카드가 먼저 보이고 그림은 다음 틈에 (여러 장을 한꺼번에 찍어도 패널이 멈추지 않게)
    let t = 0;
    itemIconReady(id).then(() => { if (alive) t = setTimeout(() => { if (alive) setUrl(itemIcon(id)); }, 0); });
    return () => { alive = false; clearTimeout(t); };
  }, [id]);
  return <span className="item-icon">{url ? <img src={url} alt="" draggable={false} /> : fallback}</span>;
}

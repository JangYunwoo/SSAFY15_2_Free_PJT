import { useEffect, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';

// 섬 지도 (히트맵): 사람들이 많이 머문 곳을 섬 지도 위에 색으로. 지도 · 계산 코드는 이 탭을 열 때만 받는다 (관리자 첫 화면을 무겁게 하지 않게)
const DAYS = [1, 7, 30];
const why = (e) => e?.message || '요청에 실패했어요';
const loadHeat = () => Promise.all([import('./islandHeatmap.js'), import('../src/game/seoulMap.js')])
  .then(([heat, { SeoulMap, NX, HX, HZ }]) => ({ heat, map: new SeoulMap(), NX, HX, HZ }));
let shared = null; // 지도 만들기는 1초쯤 걸려서 한 번만

export default function IslandHeatmap() {
  const [kit, setKit] = useState(null);
  const [island, setIsland] = useState('seoul');
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const canvas = useRef(null);

  useEffect(() => {
    shared ??= loadHeat();
    shared.then(setKit).catch((e) => { shared = null; setError(why(e)); });
  }, []);
  useEffect(() => {
    setData(null); setError('');
    call('GET', `/admin/heatmap?days=${days}`).then(setData).catch((e) => setError(why(e)));
  }, [days]);

  const groups = kit && data ? kit.heat.splitByIsland(data.cells, data.cell) : null;
  const group = groups?.[island];

  useEffect(() => {
    if (!kit || !group || !canvas.current) return;
    const { heat, map, NX, HX, HZ } = kit;
    const b = heat.islandBounds(island);
    const w = Math.ceil(b.x1 - b.x0), h = Math.ceil(b.z1 - b.z0);
    const scale = Math.max(1, Math.floor(Math.min(900 / w, 640 / h)));
    const c = canvas.current;
    c.width = w * scale; c.height = h * scale;
    const ctx = c.getContext('2d');
    // 바탕 지도: 1칸 = 1px 로 그린 뒤 늘린다
    const base = document.createElement('canvas');
    base.width = w; base.height = h;
    const bctx = base.getContext('2d'), img = bctx.createImageData(w, h);
    for (let pz = 0; pz < h; pz++) {
      for (let px = 0; px < w; px++) {
        const tx = Math.floor(b.x0 + px + HX), tz = Math.floor(b.z0 + pz + HZ);
        const k = tz * NX + tx;
        const rgb = tx >= 0 && tx < NX && tz >= 0 && k < map.tile.length ? heat.tileRgb(map, k) : [54, 178, 224];
        img.data.set([rgb[0], rgb[1], rgb[2], 255], (pz * w + px) * 4);
      }
    }
    bctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(0, 0, c.width, c.height); // 색칠한 칸이 잘 보이게 바탕을 옅게
    for (const cell of group.cells) {
      ctx.fillStyle = heat.heatColor(heat.heatLevel(cell.n, group.max));
      ctx.fillRect((cell.x - b.x0) * scale, (cell.z - b.z0) * scale, data.cell * scale, data.cell * scale);
    }
  }, [kit, group, island, data]);

  const hot = kit && group ? kit.heat.hotspots(group, island) : [];
  const minutes = (n) => Math.round((n * (data?.intervalSeconds || 10)) / 60);
  return (
    <section>
      <div className="section-head">
        <h2>섬 지도 <small className="freshness">10초마다 기록 · 지금까지 반영</small></h2>
        <p className="muted">사람들이 섬 바깥에서 오래 머문 곳일수록 빨갛게 보여요. 누가 있었는지는 남기지 않아요 (좌표만, 30일 보관).</p>
      </div>
      <div className="row">
        <div className="segmented" role="tablist" aria-label="섬 고르기">
          {[['seoul', '서울'], ['gangwon', '강원'], ['farm', '농장섬']].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={island === id} className={island === id ? 'on' : ''} onClick={() => setIsland(id)}>
              {label}{groups ? ` (${groups[id].total.toLocaleString('ko-KR')})` : ''}
            </button>
          ))}
        </div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="기간">
          {DAYS.map((d) => <option key={d} value={d}>최근 {d}일</option>)}
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      {!error && (!kit || !data) && <p className="muted">지도를 그리는 중…</p>}
      {group && group.total === 0 && <p className="muted">이 기간에 이 섬 바깥에 머문 기록이 없어요.</p>}
      <div className="heatmap-wrap"><canvas ref={canvas} className="heatmap" aria-label="섬 지도 히트맵" /></div>
      <div className="heat-legend" aria-hidden="true"><span>적음</span><i /><span>많음</span></div>
      {hot.length > 0 && (
        <>
          <h3>가장 붐빈 곳</h3>
          <table>
            <thead><tr><th>순위</th><th>어디</th><th>좌표</th><th>머문 시간 (합)</th><th>이 섬에서 차지</th></tr></thead>
            <tbody>
              {hot.map((s, i) => (
                <tr key={`${s.x},${s.z}`}><td>{i + 1}</td><td>{s.where}</td><td><small>{s.x}, {s.z}</small></td><td>약 {minutes(s.n).toLocaleString('ko-KR')}분</td><td>{Math.round(s.share * 1000) / 10}%</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

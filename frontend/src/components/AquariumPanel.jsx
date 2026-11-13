import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { fishingApi } from '../api/fishingApi.js';
import { aquariumApi, friendlyError } from '../api/boatAquariumApi.js';
import { newKey } from '../api/v1.js';
import { GRADE_COLOR, GRADE_LABEL } from '../fishdex/fishDexView.js';
import { pendingKeys } from '../game/pendingKeys.js';
import { AQUARIUMS, canAddFish, fishSlots, smallestTankFor, usedSlots } from '../game/aquariumSwim.js';
import { FishPicture, FishViews } from './PhoneFishDex.jsx';
import { sortFishInventory } from '../fishdex/fishInventory.js';
import './aquariumPreview.css';

// 🐠 집 수족관: 수족관 앞에서 E → 수족관 물고기 · 가방 물고기. 주인만 넣기 · 꺼내기, 방문자는 구경만
//  ui.aquarium = { spaceId, canEdit }. 넣기 · 꺼내기는 같은 물고기에 같은 key 를 다시 써서 (통신 재시도) 한 번만 바뀜
export default function AquariumPanel({ engine }) {
  const st = useUi((s) => s.aquarium);
  if (!st || !engine) return null;
  return <Aquarium engine={engine} spaceId={st.spaceId} canEdit={st.canEdit} />;
}

const fishLabel = (f) => `${f.name}${f.lengthCm ? ` · ${Number(f.lengthCm).toFixed(1)}cm · ${fishSlots(Number(f.lengthCm))}칸` : ''}`;
const tankLabel = (t) => {
  const a = AQUARIUMS[t.itemId];
  return `${a?.name || t.itemId} ${t.capacity}칸 · ${t.maxCm ? `${t.maxCm}cm까지` : '크기 제한 없음'}`;
};
// 가방 물고기 버튼: 넣을 수 있으면 '넣기', 아니면 왜 안 되는지
const ADD_LABEL = { ok: '넣기', full: '자리 없음', tooBig: '너무 커요', none: '수족관 없음' };

const fishSpecies = (f) => ({ ...f, code: f.speciesCode || f.code, obtained: true });

export function AquariumFishPreview({ fish }) {
  return <aside className="aquarium-preview" aria-label={`${fish.name} 미리보기`}>
    <b>{fish.name}</b>
    <FishViews key={fish.id} species={fishSpecies(fish)} />
    <p>{fishLabel(fish)}</p>
    {fish.grade && <span style={{ color: GRADE_COLOR[fish.grade] }}>{GRADE_LABEL[fish.grade] || fish.grade}</span>}
  </aside>;
}

export function FishRow({ f, action, busy, title, onClick, onPreview, selected = false }) {
  return (
    <li className={`aquarium-fish${selected ? ' selected' : ''}`}>
      <button type="button" className="aquarium-fish-pick" aria-label={`${fishLabel(f)} 미리보기`} aria-pressed={selected} onClick={onPreview}>
        <FishPicture key={f.speciesCode || f.code || f.id} species={fishSpecies(f)} />
        <span className="aquarium-name">{fishLabel(f)}{f.recordOnly ? ' · 기록' : ''}</span>
      </button>
      {f.grade && <span className="aquarium-grade" style={{ color: GRADE_COLOR[f.grade] }}>{GRADE_LABEL[f.grade] || f.grade}</span>}
      {action && <button type="button" className="btn" disabled={busy} title={title} onClick={onClick}>{action}</button>}
    </li>
  );
}

function Aquarium({ engine, spaceId, canEdit }) {
  const [tank, setTank] = useState({ state: 'loading' });
  const [bag, setBag] = useState({ state: canEdit ? 'loading' : 'idle', list: [] });
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const alive = useRef(true);
  const keys = useRef(pendingKeys(newKey));
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && e.target.tagName !== 'INPUT') { e.preventDefault(); engine.closeAquarium(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  const show = (r) => { if (!alive.current) return; setTank({ state: 'ok', ...r }); engine.aquariumChanged(r.fish || []); };
  const loadBag = () => Promise.all([fishingApi.inventory(), aquariumApi.records(spaceId)])
    .then(([r, records]) => alive.current && setBag({ state: 'ok', list: [...(r?.items || []), ...(records?.items || [])] }))
    .catch((e) => alive.current && setBag({ state: 'error', list: [], error: friendlyError(e, '가방을 불러오지 못했어요.') }));

  useEffect(() => {
    aquariumApi.view(spaceId).then(show).catch((e) => alive.current && setTank({ state: 'error', error: friendlyError(e, '수족관을 불러오지 못했어요.') }));
    if (canEdit) void loadBag();
  }, [spaceId, canEdit]);

  async function move(kind, f) {
    if (busy) return; // 두 번 누름 막기 (서버도 같은 물고기는 한 번만 바꿈)
    setBusy(f.id); setMsg(''); sfx.click();
    const k = keys.current.get(`${kind}:${f.id}`);
    try {
      const r = kind === 'put' ? await aquariumApi.put(spaceId, f.id, k) : await aquariumApi.take(spaceId, f.id, k);
      keys.current.done(`${kind}:${f.id}`);
      if (kind === 'put') show(r);
      else show({ ...tank, fish: r.fish, capacity: r.capacity ?? tank.capacity, used: r.used });
      await loadBag();
      if (alive.current) setMsg(kind === 'put' ? `${f.name}을(를) 수족관에 넣었어요.` : f.recordOnly ? `${f.name} 기록 전시를 해제했어요.` : `${f.name}을(를) 가방에 넣었어요.`);
    } catch (e) {
      // 통신이 끊긴 경우만 같은 key 를 남겨 다시 누르면 같은 요청이 됨. 서버가 거절했으면 새 key
      if (e?.status && e.status < 500) keys.current.done(`${kind}:${f.id}`);
      if (alive.current) setMsg(friendlyError(e));
      if (e?.status && e.status < 500) {
        aquariumApi.view(spaceId).then(show).catch(() => {});
        void loadBag();
      }
    } finally {
      if (alive.current) setBusy(null);
    }
  }

  const fish = sortFishInventory(tank.fish || []);
  const bagFish = sortFishInventory(bag.list);
  const selected = [...fish, ...bagFish].find((f) => f.id === selectedId);
  const tankIds = (tank.tanks || []).map((t) => t.itemId);
  const used = tank.used ?? usedSlots(fish);
  const fit = (f) => canAddFish(tankIds, fish, f);
  return (
    <div className="panel shop-panel aquarium-panel" role="dialog" aria-label="수족관">
      <div className="shop-head">
        <b>🐠 수족관</b>
        {tank.state === 'ok' && <span className="aquarium-count">{fish.length}마리 · {used} / {tank.capacity}칸</span>}
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeAquarium(); }}>닫기</button>
      </div>
      {tank.state === 'loading' && <p>불러오는 중…</p>}
      {tank.state === 'error' && <p role="alert">{tank.error}</p>}
      {tank.state === 'ok' && (
        <>
          {!!tank.tanks?.length && <p className="aquarium-note">{tank.tanks.map(tankLabel).join(' / ')}</p>}
          <p className="aquarium-note">물고기 그림이나 이름을 눌러 생김새를 확인하세요. 희귀도 → 가나다 → 큰 순으로 정렬돼요.</p>
          <div className={`aquarium-content${selected ? ' has-preview' : ''}`}>
          <div className="aquarium-fish-lists">
          <h4>수족관 안</h4>
          {fish.length ? (
            <ul className="aquarium-list">
              {fish.map((f) => <FishRow key={f.id} f={f} selected={f.id === selectedId} onPreview={() => setSelectedId(f.id)} busy={!!busy} action={canEdit ? (f.recordOnly ? '전시 해제' : '꺼내기') : null} onClick={() => move('take', f)} />)}
            </ul>
          ) : <p className="aquarium-empty">{canEdit ? '아직 물고기가 없어요. 가방에서 넣어 보세요.' : '아직 물고기가 없어요.'}</p>}
          {canEdit && (
            <>
              <h4>가방 물고기 · 판매한 물고기 기록</h4>
              {bag.state === 'loading' && <p>불러오는 중…</p>}
              {bag.state === 'error' && <p role="alert">{bag.error}</p>}
              {bag.state === 'ok' && !bag.list.length && <p className="aquarium-empty">가방에 물고기가 없어요. 바다나 한강에서 낚아 오세요.</p>}
              {bag.state === 'ok' && !!bag.list.length && (
                <ul className="aquarium-list">
                  {bagFish.map((f) => {
                    const why = fit(f);
                    const title = why === 'tooBig' ? `${AQUARIUMS[smallestTankFor(Number(f.lengthCm) || 0)].name}이 필요해요.` : undefined;
                    return <FishRow key={f.id} f={f} selected={f.id === selectedId} onPreview={() => setSelectedId(f.id)} busy={!!busy || why !== 'ok'} action={why === 'ok' && f.recordOnly ? '기록 전시' : ADD_LABEL[why]} title={title} onClick={() => move('put', f)} />;
                  })}
                </ul>
              )}
              <p className="aquarium-note">큰 물고기는 칸을 더 차지해요 (30cm까지 1칸 · 80cm까지 2칸 · 150cm까지 4칸 · 그보다 크면 6칸). 가방 물고기는 꺼내면 가방으로 돌아와요. 판매 기록은 전시만 하며 해제해도 가방에 생기거나 다시 팔 수 없어요.</p>
            </>
          )}
          </div>
          {selected && <AquariumFishPreview fish={selected} />}
          </div>
        </>
      )}
      {msg && <p className="aquarium-msg" role="status">{msg}</p>}
    </div>
  );
}

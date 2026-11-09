import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { fishingApi } from '../api/fishingApi.js';
import { aquariumApi, friendlyError } from '../api/boatAquariumApi.js';
import { newKey } from '../api/v1.js';
import { GRADE_COLOR, GRADE_LABEL } from '../fishdex/fishDexView.js';
import { pendingKeys } from '../game/pendingKeys.js';

// 🐠 집 수족관: 수족관 앞에서 E → 수족관 물고기 · 가방 물고기. 주인만 넣기 · 꺼내기, 방문자는 구경만
//  ui.aquarium = { spaceId, canEdit }. 넣기 · 꺼내기는 같은 물고기에 같은 key 를 다시 써서 (통신 재시도) 한 번만 바뀜
export default function AquariumPanel({ engine }) {
  const st = useUi((s) => s.aquarium);
  if (!st || !engine) return null;
  return <Aquarium engine={engine} spaceId={st.spaceId} canEdit={st.canEdit} />;
}

const fishLabel = (f) => `${f.name}${f.lengthCm ? ` · ${Number(f.lengthCm).toFixed(1)}cm` : ''}`;

function FishRow({ f, action, busy, onClick }) {
  return (
    <li className="aquarium-fish">
      <span className="aquarium-dot" style={{ background: f.color || '#8fd3ff' }} aria-hidden="true" />
      <span className="aquarium-name">{fishLabel(f)}</span>
      {f.grade && <span className="aquarium-grade" style={{ color: GRADE_COLOR[f.grade] }}>{GRADE_LABEL[f.grade] || f.grade}</span>}
      {action && <button type="button" className="btn" disabled={busy} onClick={onClick}>{action}</button>}
    </li>
  );
}

function Aquarium({ engine, spaceId, canEdit }) {
  const [tank, setTank] = useState({ state: 'loading' });
  const [bag, setBag] = useState({ state: canEdit ? 'loading' : 'idle', list: [] });
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState('');
  const alive = useRef(true);
  const keys = useRef(pendingKeys(newKey));
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && e.target.tagName !== 'INPUT') { e.preventDefault(); engine.closeAquarium(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  const show = (r) => { if (!alive.current) return; setTank({ state: 'ok', ...r }); engine.aquariumChanged(r.fish || []); };
  const loadBag = () => fishingApi.inventory()
    .then((r) => alive.current && setBag({ state: 'ok', list: r?.items || [] }))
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
      else show({ ...tank, fish: r.fish, capacity: r.capacity ?? tank.capacity });
      await loadBag();
      if (alive.current) setMsg(kind === 'put' ? `${f.name}을(를) 수족관에 넣었어요.` : `${f.name}을(를) 가방에 넣었어요.`);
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

  const fish = tank.fish || [];
  const full = tank.state === 'ok' && fish.length >= (tank.capacity || 0);
  return (
    <div className="shop-panel aquarium-panel" role="dialog" aria-label="수족관">
      <div className="shop-head">
        <b>🐠 수족관</b>
        {tank.state === 'ok' && <span className="aquarium-count">{fish.length} / {tank.capacity}마리</span>}
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeAquarium(); }}>닫기</button>
      </div>
      {tank.state === 'loading' && <p>불러오는 중…</p>}
      {tank.state === 'error' && <p role="alert">{tank.error}</p>}
      {tank.state === 'ok' && (
        <>
          <h4>수족관 안</h4>
          {fish.length ? (
            <ul className="aquarium-list">
              {fish.map((f) => <FishRow key={f.id} f={f} busy={!!busy} action={canEdit ? '꺼내기' : null} onClick={() => move('take', f)} />)}
            </ul>
          ) : <p className="aquarium-empty">{canEdit ? '아직 물고기가 없어요. 가방에서 넣어 보세요.' : '아직 물고기가 없어요.'}</p>}
          {canEdit && (
            <>
              <h4>가방 물고기</h4>
              {bag.state === 'loading' && <p>불러오는 중…</p>}
              {bag.state === 'error' && <p role="alert">{bag.error}</p>}
              {bag.state === 'ok' && !bag.list.length && <p className="aquarium-empty">가방에 물고기가 없어요. 바다나 한강에서 낚아 오세요.</p>}
              {bag.state === 'ok' && !!bag.list.length && (
                <ul className="aquarium-list">
                  {bag.list.map((f) => <FishRow key={f.id} f={f} busy={!!busy || full} action={full ? '꽉 참' : '넣기'} onClick={() => move('put', f)} />)}
                </ul>
              )}
              <p className="aquarium-note">수족관에 넣은 물고기는 팔 수 없어요. 꺼내면 가방으로 돌아와요.</p>
            </>
          )}
        </>
      )}
      {msg && <p className="aquarium-msg" role="status">{msg}</p>}
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import { fishingAdminApi } from './fishingAdmin.js';
import { askConfirm } from './adminDialog.js';

// 유저 상세 창 「물고기 도감 전부 보기」 ON · OFF (관리자 QA 확인용)
// 켜기 = 낚시 · 도감의 「도감 모두 켜기」 (공개 어종 전부 · 보상 없음), 끄기 = 그때 넣은 칸만 지움 (직접 낚은 기록은 그대로)
const fishing = fishingAdminApi(call, newKey);
const why = (e) => e?.message || '요청에 실패했어요';

export default function FishDexSwitch({ player }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    fishing.unlockAllState(player.id).then(setState).catch((e) => setMsg(why(e)));
  }, [player.id]);
  useEffect(load, [load]);

  const enabled = !!state?.enabled;
  const toggle = async () => {
    const ask = enabled ? `${player.nickname} 님의 물고기 도감 전부 보기를 끌까요?\n직접 낚은 물고기는 그대로 남아요.`
      : `${player.nickname} 님의 물고기 도감을 전부 열까요?\n보상(냥 · 경험치 · 칭호)은 나가지 않아요.`;
    if (!(await askConfirm(ask))) return;
    const reason = enabled ? '관리자 도감 전부 보기 끄기' : '관리자 도감 전부 보기 켜기';
    setBusy(true); setMsg('');
    (enabled ? fishing.lockAll(player.id, reason) : fishing.unlockAll(player.id, reason))
      .then(() => { setMsg(enabled ? '도감 전부 보기를 껐어요.' : '도감을 전부 열었어요.'); load(); })
      .catch((e) => setMsg(why(e)))
      .finally(() => setBusy(false));
  };

  return <section className="story-admin" aria-label="물고기 도감 전부 보기">
    <h3>물고기 도감 전부 보기</h3>
    <div className="row">
      <span className="muted" role="status">{state ? (enabled ? `켜짐 · ${state.unlocked}종 열림` : '꺼짐') : '불러오는 중…'}</span>
      <button type="button" onClick={toggle} disabled={busy || !state} aria-pressed={enabled}>
        {enabled ? '🐟 ON → 끄기' : '🐟 OFF → 켜기'}
      </button>
    </div>
    {msg && <p className="muted">{msg}</p>}
  </section>;
}

import { useEffect, useState } from 'react';
import { raceEventApi } from '../api/raceEventApi.js';
import { TRACK_DEFS } from '../game/minigames/kartTracks.js';

// 19단계 대회 · 시즌 (회원): 오늘의 일일 · 이번 주 주간 대회(타임어택 기록이 자동 참가) · 끝난 대회 보상 받기 · 켜진 시즌
const trackName = (id) => TRACK_DEFS.find((t) => t.id === id)?.name ?? id;
const left = (iso) => { const ms = Date.parse(iso) - Date.now(); if (ms <= 0) return '끝'; const h = Math.floor(ms / 3.6e6); return h >= 24 ? `${Math.floor(h / 24)}일 남음` : `${h}시간 ${Math.floor((ms % 3.6e6) / 6e4)}분 남음`; };

export default function RaceEvents({ onCoins }) {
  const [cups, setCups] = useState(null);
  const [season, setSeason] = useState(null);
  const [msg, setMsg] = useState('');
  const load = () => {
    raceEventApi.cups().then(setCups).catch(() => setCups(null));
    raceEventApi.season().then(setSeason).catch(() => setSeason(null));
  };
  useEffect(load, []);
  const claim = async (key) => {
    try { const r = await raceEventApi.claim(key); setMsg(r.replay ? '이미 받은 보상이에요' : `+${r.awardedCoins}벨 받았어요`); if (r.totalCoins != null) onCoins?.(r.totalCoins); load(); }
    catch (e) { setMsg(e?.message || '보상을 받지 못했어요'); }
  };
  if (!cups && !season) return null;
  return (
    <div className="race-events" id="raceEvents">
      {cups?.open?.map((c) => (
        <div key={c.key} className="race-event">
          <b>{c.kind === 'DAILY' ? '🏁 오늘의 대회' : '🏆 이번 주 대회'}</b> {trackName(c.trackId)} 타임어택 · {left(c.endsAt)} · 참가 {c.entries}명
          {c.mine ? <span> · 내 순위 {c.mine.rank}위 ({c.mine.time.toFixed(2)}초)</span> : <span> · 이 트랙 타임어택을 달리면 자동 참가</span>}
        </div>
      ))}
      {cups?.previous?.filter((c) => c.mine).map((c) => (
        <div key={c.key} className="race-event">
          지난 {c.kind === 'DAILY' ? '일일' : '주간'} 대회 {c.mine.rank}위 · {c.mine.reward}벨
          {c.claimable ? <button type="button" className="btn small green" onClick={() => claim(c.key)}>보상 받기</button> : c.claimed ? <small> (받음)</small> : null}
        </div>
      ))}
      {season?.season && (
        <div className="race-event">
          <b>🗓️ {season.season.name}</b> · {season.season.tracks.map(trackName).join(' · ')} 타임어택 · 상위 {season.season.rewardTop}명 {season.season.badge.emoji} {season.season.badge.label} 배지
          {season.mine ? <span> · 내 순위 {season.mine.rank}위</span> : null}
        </div>
      )}
      {msg && <div className="sub">{msg}</div>}
    </div>
  );
}

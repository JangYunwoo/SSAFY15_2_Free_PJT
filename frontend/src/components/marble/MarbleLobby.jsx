import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Avatar, npcLook } from '../../game/character.js';
import { renderOffWorld } from '../../game/toon.js';
import { estimateText, settingsError, won as formatMoney, currencyUnit, roomBalance, PLAYER_COLORS } from '../../game/marbleView.js';

// 방 설정: 정원 · 라운드 수 · 1인 베팅액. 선택지와 범위는 서버 config 그대로
function SettingsFields({ config, value, onChange, disabled, minCapacity = 0 }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const capacities = Array.from({ length: config.maxPlayers - config.minPlayers + 1 }, (_, i) => config.minPlayers + i);
  return <>
    <fieldset><legend>베팅 재화</legend>{[['COIN', '냥'], ['LOUNGE_CHIP', '카지노 칩']].map(([currency, label]) => <button type="button" key={currency} disabled={disabled} aria-pressed={(value.currency || 'COIN') === currency} onClick={() => set({ currency })}>{label}</button>)}</fieldset>
    <fieldset><legend>정원</legend>{capacities.map((n) => <button type="button" key={n} disabled={disabled || n < minCapacity} aria-pressed={value.capacity === n} onClick={() => set({ capacity: n })}>{n}명</button>)}</fieldset>
    <fieldset><legend>라운드 수 · {estimateText(value.rounds || 0, config.secondsPerRound)}</legend>{config.roundOptions.map((n) => <button type="button" key={n} disabled={disabled} aria-pressed={value.rounds === n} onClick={() => set({ rounds: n })}>{n}</button>)}
      <input type="number" aria-label="라운드 수 직접 입력" min={config.minRounds} max={config.maxRounds} disabled={disabled} value={value.rounds} onChange={(event) => set({ rounds: Number(event.target.value) })} /></fieldset>
    <fieldset><legend>1인 베팅 ({currencyUnit(value.currency)})</legend>{config.stakeOptions.map((n) => <button type="button" key={n} disabled={disabled} aria-pressed={value.stake === n} onClick={() => set({ stake: n })}>{n.toLocaleString('ko-KR')}</button>)}
      <input type="number" aria-label="1인 베팅 금액 직접 입력" min={config.minStake} max={config.maxStake} step={config.stakeStep} disabled={disabled} value={value.stake} onChange={(event) => set({ stake: Number(event.target.value) })} /></fieldset>
  </>;
}
const StakeNote = ({ stake, currency }) => <ul className="marble-stake-note"><li>1인 베팅 {formatMoney(stake, currency)}</li><li>예치한 재화로 부동산을 구매하고 통행료를 지불합니다.</li><li>종료 후 남은 자산을 정산합니다. 수수료는 없어요.</li></ul>;

export function MarbleLobby({ rooms, config, busy, loading, onCreate, onJoin }) {
  const [name, setName] = useState(''), [settings, setSettings] = useState(null);
  useEffect(() => { if (config && !settings) setSettings({ capacity: config.maxPlayers, rounds: config.defaultRounds, stake: config.defaultStake, currency: 'COIN' }); }, [config]);
  const problem = settings ? settingsError(config, settings) : '';
  return <div className="poker-friends-lobby marble-lobby">
    <section><h3>친구들과 방 만들기</h3>{settings && <form onSubmit={(event) => { event.preventDefault(); if (!problem) onCreate({ name, ...settings }); }}>
      <label>방 이름<input placeholder="방 이름" maxLength={30} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <SettingsFields config={config} value={settings} onChange={setSettings} disabled={busy} />
      <StakeNote stake={settings.stake} currency={settings.currency} />
      {problem && <p className="marble-warning" role="alert">{problem}</p>}
      <button className="primary" disabled={busy || loading || !!problem}>방 만들기</button><small>대기실에 들어가는 것만으로는 잔액이 줄지 않아요. 시작할 때 모두 함께 맡겨요.</small>
    </form>}</section>
    <section className="marble-rooms"><h3>열린 방</h3>{loading && <p>방을 불러오는 중…</p>}{!loading && !rooms.length && <p>첫 방을 만들어 보세요.</p>}
      {rooms.map((item) => <div className="poker-room" key={item.id}><div><b title={item.name}>{item.name}</b><small>{item.count} / {item.capacity}명 · {item.rounds}라운드 · 1인 {formatMoney(item.stake, item.currency)}</small></div>
        <button disabled={busy || item.playing || item.count >= item.capacity} onClick={() => onJoin(item.id)}>{item.playing ? '진행 중' : item.count >= item.capacity ? '가득 참' : '참가'}</button></div>)}</section>
  </div>;
}

// 좌석에 선 주민들 (한 캔버스에 정원만큼 자리)
function SeatAvatars({ seats, capacity }) {
  const host = useRef(null);
  const key = seats.map((seat) => seat.id).join(',');
  useEffect(() => {
    const el = host.current; if (!el) return undefined;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    const w = el.clientWidth || 640, h = 150; renderer.setSize(w, h, false); renderer.domElement.style.cssText = 'display:block;width:100%;height:150px'; el.append(renderer.domElement);
    const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight('#fff7e8', '#bf785b', 1.9)); scene.add(new THREE.AmbientLight('#ffffff', 0.75));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6); sun.position.set(3, 5, 4); scene.add(sun);
    // 세로 1.9(발밑 -0.1 ~ 머리 위 1.8)에 맞추고, 가로는 좌석 카드 칸과 같은 간격으로 세운다
    const width = 1.9 * w / h, camera = new THREE.OrthographicCamera(-width / 2, width / 2, 1.8, -0.1, 0.1, 20);
    camera.position.set(0, 0, 6); camera.lookAt(0, 0, 0);
    const avatars = seats.map((seat, n) => { const a = new Avatar(seat.look || npcLook({ shirt: PLAYER_COLORS[n] }), { height: 1.5 }); a.root.position.x = (n - (capacity - 1) / 2) * (width / capacity); scene.add(a.root); return a; });
    let frame, alive = true, until = performance.now() + 4000; // 옷 텍스처가 늦게 붙는 동안만 다시 그림
    const draw = () => { if (!alive) return; renderOffWorld(renderer, scene, camera); if (performance.now() < until) frame = requestAnimationFrame(draw); };
    draw();
    return () => { alive = false; cancelAnimationFrame(frame); avatars.forEach((a) => a.dispose()); renderer.dispose(); renderer.domElement.remove(); };
  }, [key, capacity]);
  return <div className="marble-seat-avatars" ref={host} aria-hidden="true" />;
}

export function MarbleWaiting({ room, busy, act, onLeave }) {
  const mine = room.seats.find((seat) => seat.id === room.you), host = room.host === room.you;
  const [draft, setDraft] = useState(null);
  useEffect(() => { setDraft(null); }, [room.settingsVersion]);
  const applied = { capacity: room.capacity, rounds: room.rounds, stake: room.stake, currency: room.currency || 'COIN' }, settings = draft || applied;
  const problem = settingsError(room.config, settings), changed = !!draft && JSON.stringify(draft) !== JSON.stringify(applied);
  const won = (n) => formatMoney(n, room.currency);
  const balance = roomBalance(room), short = balance != null && balance < room.stake;
  const others = room.seats.filter((seat) => !seat.host), allReady = others.length > 0 && others.every((seat) => seat.ready);
  const v = room.settingsVersion;
  return <div className="marble-waiting">
    <div className="poker-table-heading"><b title={room.name}>{room.name}</b><span>{room.rounds}라운드 · {estimateText(room.rounds, room.config.secondsPerRound)} · 1인 베팅 {won(room.stake)}</span><span>{room.seats.length} / {room.capacity}명</span></div>
    <SeatAvatars seats={room.seats} capacity={room.capacity} />
    <ol className="marble-seats" style={{ '--seats': room.capacity }}>{Array.from({ length: room.capacity }, (_, n) => {
      const seat = room.seats[n];
      if (!seat) return <li key={n} className="marble-seat empty">빈자리</li>;
      return <li key={seat.id} className={`marble-seat${seat.ready || seat.host ? ' ready' : ''}`} style={{ '--seat': PLAYER_COLORS[n] }}>
        <b title={seat.name}><i aria-hidden="true">{n + 1}</i>{seat.name}{seat.id === room.you ? ' (나)' : ''}</b>
        <span>{seat.host && <em>방장</em>}{!seat.present ? '자리 비움' : seat.host ? '시작 대기' : seat.ready ? '준비 완료' : '준비 중'}</span></li>;
    })}</ol>
    <div className="marble-waiting-body">
      <section className="marble-settings"><h3>방 설정{host ? '' : ' (방장만 변경)'}</h3>
        <SettingsFields config={room.config} value={settings} onChange={setDraft} disabled={busy || !host} minCapacity={room.seats.length} />
        {host && changed && <><p className="marble-warning">{problem || '설정을 바꾸면 모두의 준비가 풀려요.'}</p>
          <button type="button" disabled={busy || !!problem} onClick={() => act({ kind: 'settings', ...draft })}>설정 적용</button></>}
      </section>
      <section className="marble-start"><StakeNote stake={room.stake} currency={room.currency} />
        {short && <p className="marble-warning" role="alert">{currencyUnit(room.currency)}이 부족해요. 보유 {won(balance)} · 필요 {won(room.stake)}</p>}
        {room.phase === 'finished' && <p>다시 하려면 다시 준비해 주세요. 새 경기를 시작할 때 베팅액을 새로 맡겨요.</p>}
        {host ? <><button type="button" className="primary" disabled={busy || changed || short || room.seats.length < room.config.minPlayers || !allReady} onClick={() => act({ kind: 'start', settingsVersion: v })}>{won(room.stake)} 맡기고 시작</button>
          <p>{room.seats.length < room.config.minPlayers ? '두 명 이상 모이면 시작할 수 있어요.' : allReady ? '모두 준비됐어요.' : '모두 준비하면 시작할 수 있어요.'}</p></>
          : <><button type="button" className="primary" disabled={busy || (short && !mine?.ready)} aria-pressed={!!mine?.ready} onClick={() => act({ kind: 'ready', settingsVersion: v, on: !mine?.ready })}>{mine?.ready ? '준비 취소' : '준비'}</button>
            <p>{mine?.ready ? '방장이 시작할 때까지 기다려 주세요.' : '준비하면 방장이 시작할 수 있어요.'}</p></>}
      </section>
    </div>
    <footer className="poker-friends-footer"><span>방장이 나가면 먼저 들어온 사람이 방장이 돼요</span><button disabled={busy} onClick={onLeave}>방 나가기</button></footer>
  </div>;
}

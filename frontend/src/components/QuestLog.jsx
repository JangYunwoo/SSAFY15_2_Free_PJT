import { useEffect, useRef, useState } from 'react';
import { useUi, questCompleted } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { questApi, newKey } from '../api/questApi.js';
import { questState, remaining } from '../game/storyQuest.js';
import { useStoryGates, autoMoveLockedProps } from './useStoryGates.js';

// 📖 퀘스트 수첩: 수락·진행·완료 장소 확인과 지도·길 안내·자동이동
//  HUD 📖 퀘스트 버튼·진행 표시를 누르거나 Q 키로 열고 Esc·Q 로 닫음 · ui.questLog = { tab }
//  잠김(선행 퀘스트)·완료(한 번만 하는 퀘스트)·남은 목표 장소는 서버의 퀘스트 정의와 실행 기록으로 계산
const TABS = [['active', '진행 중'], ['routines', '반복 퀘스트'], ['open', '받을 수 있음'], ['done', '완료']];
const ACTIVE = ['ACCEPTED', 'IN_PROGRESS', 'READY_TO_CLAIM'];

export default function QuestLog({ engine }) {
  const log = useUi((s) => s.questLog);
  const owner = useUi((s) => s.player?.id);
  if (!log || !engine) return null;
  return <Log key={owner || 'guest'} engine={engine} tab={log.tab} code={log.code} />;
}

const why = (e) => (e?.status === 401 ? '로그인하면 볼 수 있어요. 시작 화면에서 로그인해 주세요.' : e?.message || '불러오지 못했어요');
const day = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`; };

function Log({ engine, tab, code }) {
  const [routineType, setRoutineType] = useState('daily');
  const routineTab = tab === 'routines' ? routineType : ['daily', 'repeat'].includes(tab) ? tab : null;
  const [data, setData] = useState({ state: 'loading' }); // { state: loading | ok | error, quests, runs, error }
  const alive = useRef(true);
  const keys = useRef(new Map());
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const requests = useUi((s) => s.npcRequests || []); // 받은 주민 부탁 (engine 이 주민 수첩으로 채움)
  useEffect(() => {
    if (!code || data.state !== 'ok') return;
    const item = [...document.querySelectorAll('[data-quest-code]')].find((el) => el.dataset.questCode === code);
    item?.scrollIntoView({ block: 'nearest' }); item?.focus({ preventScroll: true });
  }, [code, data, tab]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const onKey = (e) => { if ((e.key === 'Escape' || e.code === 'KeyQ') && e.target.tagName !== 'INPUT') { e.preventDefault(); sfx.click(); engine.closeQuestLog(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  useEffect(() => {
    if (busy) return;
    let stopped = false;
    const load = () => Promise.all([questApi.listQuests(), questApi.myQuestRuns(), questApi.dailyBonus()])
      .then(([q, r, bonus]) => !stopped && alive.current && setData({ state: 'ok', quests: q || [], runs: r || [], bonus }))
      .catch((e) => !stopped && alive.current && setData({ state: 'error', error: why(e) }));
    load();
    const timer = setInterval(load, 30000);
    return () => { stopped = true; clearInterval(timer); };
  }, [busy]);

  const act = async (quest, run) => {
    if (busy) return;
    const action = run ? `claim:${run.questRunId}` : `accept:${quest.code}`;
    if (!keys.current.has(action)) keys.current.set(action, newKey());
    setBusy(true); setMessage('');
    try {
      const result = run ? await questApi.claim(run.questRunId, keys.current.get(action)) : await questApi.acceptQuest(quest.code, keys.current.get(action));
      if (!alive.current) return;
      keys.current.delete(action);
      if (run) { engine.coinsChanged(result.coinBalance); sfx.gold(); questCompleted({ code: quest.code, title: quest.title, coins: result.grantedCoins, icon: '📖' }); }
      await engine.refreshQuests();
      const [quests, runs, bonus] = await Promise.all([questApi.listQuests(), questApi.myQuestRuns(), questApi.dailyBonus()]);
      if (!alive.current) return;
      setData({ state: 'ok', quests: quests || [], runs: runs || [], bonus });
      setMessage(run ? `완료! ${result.grantedCoins}냥을 받았어요.` : '퀘스트를 받았어요. 지도에서 목표 장소를 확인하세요.');
    } catch (error) {
      if (!alive.current) return;
      if (error.status && error.status < 500) keys.current.delete(action);
      setMessage(why(error));
    } finally { if (alive.current) setBusy(false); }
  };

  const claimBonus = async () => {
    if (busy || !data.bonus?.eligible) return;
    const action = `daily-bonus:${data.bonus.periodStart}`;
    if (!keys.current.has(action)) keys.current.set(action, newKey());
    setBusy(true); setMessage('');
    try {
      const result = await questApi.claimDailyBonus(keys.current.get(action));
      if (!alive.current) return;
      keys.current.delete(action); engine.coinsChanged(result.coinBalance);
      sfx.gold(); questCompleted({ title: '일일 퀘스트 모두 완료', coins: result.grantedCoins, icon: '🎁' });
      const bonus = await questApi.dailyBonus();
      if (!alive.current) return;
      setData((old) => ({ ...old, bonus }));
      setMessage(`일일 퀘스트 모두 완료! 추가 보상 ${result.grantedCoins}냥을 받았어요.`);
    } catch (error) {
      if (!alive.current) return;
      if (error.status && error.status < 500) keys.current.delete(action);
      setMessage(why(error));
    } finally { if (alive.current) setBusy(false); }
  };

  const go = (k) => { if (tab !== k) { sfx.click(); engine.openQuestLog(k); } };
  let body;
  if (data.state === 'loading') body = <p className="bag-empty">수첩을 펴는 중…</p>;
  else if (data.state === 'error') body = <p className="bag-empty">{data.error}</p>;
  else {
    const byCode = Object.fromEntries(data.quests.map((q) => [q.code, q]));
    const active = data.runs.filter((r) => ACTIVE.includes(r.status))
      .sort((a, b) => Number(a.status === 'READY_TO_CLAIM') - Number(b.status === 'READY_TO_CLAIM'));
    const states = data.quests.map((q) => ({ quest: q, ...questState(q, data.runs) }));
    const order = { open: 0, locked: 1 };
    const lists = {
      active: [...requests.map((q) => <NpcRequest key={q.code} quest={q} />),
        ...active.map((r) => <Active key={r.questRunId} run={r} quest={byCode[r.questCode]} engine={engine} />)],
      open: states.filter((s) => s.state in order).sort((a, b) => order[a.state] - order[b.state])
        .map((s) => <Open key={s.quest.code} quest={s.quest} locked={s.state === 'locked' ? byCode[s.prerequisite] || { title: s.prerequisite } : null} engine={engine} />),
      done: data.runs.filter((r) => r.status === 'CLAIMED').sort((a, b) => String(b.claimedAt).localeCompare(String(a.claimedAt)))
        .map((r) => <Done key={r.questRunId} run={r} quest={byCode[r.questCode]} />),
    };
    const empty = { active: '진행 중인 퀘스트가 없어요. "받을 수 있음"에서 골라 보세요!', open: '지금 받을 수 있는 퀘스트를 모두 받았거나 끝냈어요.', done: '아직 끝낸 퀘스트가 없어요.' };
    if (routineTab) {
      const priority = (q) => ({ ready: 1, done: 2 }[questState(q, data.runs).state] || 0);
      const quests = data.quests.filter((q) => q.repeatType === (routineTab === 'daily' ? 'DAILY' : 'UNLIMITED') && (routineTab !== 'daily' || q.dailyAvailable !== false))
        .sort((a, b) => priority(a) - priority(b));
      body = <>
        {routineTab === 'daily' && data.bonus && <div className="quest-daily-bonus" role="group" aria-label="일일 퀘스트 전체 완료 보상">
          <span><b>🎁 전체 완료 보상 +{data.bonus.rewardCoins}냥</b><small>{data.bonus.completed}/{data.bonus.total} 완료</small></span>
          <button type="button" className="btn green" disabled={busy || !data.bonus.eligible} onClick={claimBonus}>{data.bonus.claimed ? '오늘의 추가 보상 수령 완료' : '추가 보상 받기'}</button>
        </div>}
        <ul className="quest-list">{quests.map((q) => <Routine key={q.code} quest={q} runs={data.runs} engine={engine} busy={busy} act={act} />)}</ul></>;
    } else body = lists[tab]?.length ? <ul className="quest-list">{lists[tab]}</ul> : <p className="bag-empty">{empty[tab]}</p>;
  }

  return (
    <div id="questLog" className="panel" role="dialog" aria-label="퀘스트 수첩">
      <div className="bag-head">
        <h2>📖 퀘스트 수첩</h2>
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeQuestLog(); }}>닫기</button>
      </div>
      <div className="auth-tabs quest-tabs" role="tablist" aria-label="퀘스트 종류">
        {TABS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k || (k === 'routines' && !!routineTab)} className={`chip${tab === k || (k === 'routines' && routineTab) ? ' on' : ''}`} onClick={() => go(k)}>{t}</button>)}
      </div>
      {routineTab && <div className="auth-tabs quest-subtabs" role="tablist" aria-label="반복 퀘스트 종류">
        {[['daily','일일 퀘스트'],['repeat','반복 퀘스트']].map(([value,label]) => <button type="button" role="tab" key={value} aria-selected={routineTab === value} className={`chip${routineTab === value ? ' on' : ''}`} onClick={() => { setRoutineType(value); if(tab !== 'routines') engine.openQuestLog('routines'); }}>{label}</button>)}
      </div>}
      {message && <p className="quest-state" role="status">{message}</p>}
      {body}
    </div>
  );
}

function Routine({ quest, runs, engine, busy, act }) {
  const [now, setNow] = useState(Date.now);
  const state = questState(quest, runs), run = state.run;
  const daily = quest.repeatType === 'DAILY', config = quest.objectiveConfig || {};
  const used = runs.filter((r) => r.questCode === quest.code && (!quest.periodStart || Date.parse(r.acceptedAt) >= Date.parse(quest.periodStart) || Date.parse(r.claimedAt) >= Date.parse(quest.periodStart))).length;
  const latestClaim = runs.filter((r) => r.questCode === quest.code && r.claimedAt).map((r) => Date.parse(r.claimedAt)).sort((a,b) => b-a)[0];
  const waiting = config.cooldownSeconds && latestClaim && now < latestClaim + config.cooldownSeconds * 1000;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  const status = state.state === 'ready' ? '보상 대기' : state.state === 'active' ? '진행 중' : state.state === 'done' ? '완료' : state.state === 'locked' ? '잠김' : '수락 가능';
  return <li data-quest-code={quest.code} tabIndex={-1} className={`quest-routine-card ${state.state === 'ready' ? 'ready' : state.state === 'done' ? 'done' : ''}`}>
    <div className="quest-row"><QuestTitle quest={quest} run={run} engine={engine} /><span className="quest-reward">{quest.rewardCoins}냥</span></div>
    <div className="quest-routine-meta"><span className={`quest-status ${state.state}`}>{status}</span>{run && <strong>{run.currentCount}/{run.targetCount}</strong>}{!daily && <small>{config.dailyLimit ? `오늘 ${used}/${config.dailyLimit}회` : '반복 가능'}</small>}</div>
    <p className="quest-state">{quest.description}</p>
    {run && <div className="quest-progress"><i style={{ width: `${Math.min(100, run.currentCount / Math.max(1, run.targetCount) * 100)}%` }} /></div>}
    <details className="quest-route-details"><summary>장소·길 안내 보기</summary>
      <Giver code={quest.code} engine={engine} stage={state.state === 'ready' ? '완료·보상 장소' : '수락·완료 장소'} />
      {visit(quest) && state.state !== 'done' && state.state !== 'ready' && <Checkpoints quest={quest} run={run} engine={engine} />}
      {!visit(quest) && state.state === 'active' && <CollectionLocations code={quest.code} engine={engine} />}
    </details>
    {state.state === 'ready' ? <button className="btn green" disabled={busy} onClick={() => act(quest, run)}>보상 받기</button>
      : state.state === 'active' ? null
      : state.state === 'done' ? null
      : state.state === 'locked' ? <p className="quest-lock">선행 퀘스트를 먼저 완료해 주세요</p>
      : <button className="btn green" disabled={busy || !!waiting} onClick={() => act(quest, null)}>{waiting ? `${Math.ceil((latestClaim + config.cooldownSeconds * 1000 - now) / 1000)}초 후 다시 받기` : '퀘스트 받기'}</button>}
  </li>;
}

// 누가 주는지 + 지도에서 보기
function Giver({ code, engine, stage = '수락·완료 장소' }) {
  const g = engine.questGiver(code);
  if (!g) return null;
  return (
    <p className="quest-giver">
      <span>📍 {stage}: {g.place} · {g.giver}</span>
      <LocationActions x={g.x} z={g.z} label={g.giver} engine={engine} />
    </p>
  );
}

function LocationActions({ x, z, label, engine }) {
  const gates = useStoryGates();
  return <span className="quest-location-actions">
    <button type="button" className="link-btn" onClick={() => { sfx.click(); engine.showOnMap(x, z, label); }}>지도</button>
    <button type="button" className="link-btn" onClick={() => engine.guideQuestLocation(x, z, label)}>길 안내</button>
    <button type="button" className="link-btn" {...autoMoveLockedProps(gates.autoMove)} onClick={() => engine.guideQuestLocation(x, z, label, true)}>{gates.autoMove ? '' : '🔒 '}자동이동</button>
  </span>;
}

function QuestTitle({ quest, run, engine }) {
  const locate = () => {
    const active = run && run.status !== 'READY_TO_CLAIM';
    const checkpoint = active && remaining(quest, run)[0];
    const fruit = active && !visit(quest) && engine.questCollectLocations(quest.code)[0];
    const giver = engine.questGiver(quest.code);
    const target = checkpoint ? { ...checkpoint.position, label: checkpoint.label } : fruit || (giver && { ...giver, label: giver.giver });
    if (target) engine.showOnMap(target.x, target.z, target.label);
  };
  return <button type="button" className="link-btn" onClick={locate} title="현재 단계의 퀘스트 장소를 지도에서 확인"><b>{quest.title} 📍</b></button>;
}

const visit = (quest) => quest?.objectiveConfig?.type === 'VISIT';
const chain = (quest) => (quest?.chainStep ? <small> · {quest.chainStep}단계</small> : null);

// 목표 장소 목록: 다녀온 곳 ✓, 남은 곳은 지도에서 보기
function Checkpoints({ quest, run, engine }) {
  const left = new Set(remaining(quest, run).map((c) => c.code));
  return (
    <ul className="quest-checks">
      {quest.checkpoints.map((c) => (
        <li key={c.code} className={left.has(c.code) ? '' : 'got'}>
          <span>{left.has(c.code) ? '○' : '✓'} {c.label}{c.nightOnly ? ' 🌙' : ''}</span>
          {left.has(c.code) ? <LocationActions x={c.position.x} z={c.position.z} label={c.label} engine={engine} /> : null}
        </li>
      ))}
    </ul>
  );
}

function Active({ run, quest, engine }) {
  const ready = run.status === 'READY_TO_CLAIM', pct = Math.min(100, (run.currentCount / run.targetCount) * 100);
  const giver = engine.questGiver(run.questCode)?.giver || '퀘스트 준 주민';
  const state = ready ? (visit(quest) ? `목표 장소를 다 찾았어요! ${giver}에게 돌아가세요` : `다 모았어요! ${giver}에게 가져가세요`)
    : (visit(quest) ? `${run.currentCount} / ${run.targetCount} 곳 도착` : `${run.currentCount} / ${run.targetCount} 모으는 중`);
  return (
    <li data-quest-code={run.questCode} tabIndex={-1} className={ready ? 'ready' : ''}>
      <span className={`quest-kind ${(quest?.repeatType || 'ONCE').toLowerCase()}`}>{quest?.repeatType === 'DAILY' ? '일일' : quest?.repeatType === 'UNLIMITED' ? '반복' : '일반'}</span>
      <div className="quest-row">{quest ? <QuestTitle quest={quest} run={run} engine={engine} /> : <b>{run.questCode}</b>}{chain(quest)}<span className="quest-reward"><i className="coin" />{run.rewardCoins}</span></div>
      <div className="quest-progress"><i style={{ width: `${pct}%` }} /></div>
      <p className="quest-state">{state}</p>
      {visit(quest) && !ready ? <Checkpoints quest={quest} run={run} engine={engine} /> : null}
      {!visit(quest) && !ready && <CollectionLocations code={run.questCode} engine={engine} />}
      <Giver code={run.questCode} engine={engine} stage={ready ? '완료·보상 장소' : '수락·완료 장소'} />
    </li>
  );
}

// 받은 주민 부탁 한 줄 (수락한 [🙋 부탁 있어?]): 했으면 그 주민에게 다시 말 걸어 알리면 끝 (냥은 서버가 정함)
function NpcRequest({ quest }) {
  const ready = quest.status === 'READY_TO_CLAIM';
  return (
    <li data-quest-code={quest.code} tabIndex={-1} className={ready ? 'ready' : ''}>
      <span className="quest-kind daily">부탁</span>
      <div className="quest-row"><b>{quest.icon} {quest.title}</b></div>
      <div className="quest-progress"><i style={{ width: `${ready ? 100 : 0}%` }} /></div>
      <p className="quest-state">{quest.next}</p>
    </li>
  );
}

function CollectionLocations({ code, engine }) {
  const locations = engine.questCollectLocations(code);
  return <div className="quest-state">진행 장소: 농부의마켓 광장 분수 둘레
    {locations.length ? <ul className="quest-checks">{locations.map((p, i) => <li key={`${p.x}:${p.z}`}><span>과일 수집 장소 {i + 1}</span><LocationActions {...p} engine={engine} /></li>)}</ul>
      : <p>과일이 다시 나타나면 수집 장소를 안내해요.</p>}
  </div>;
}

function Open({ quest, locked, engine }) {
  const target = quest.objectiveConfig?.targetCount;
  const goal = visit(quest) ? quest.description : (target ? `목표: ${target}개 모아서 가져다주기` : quest.description);
  return (
    <li className={locked ? 'locked' : ''}>
      <div className="quest-row">{locked ? <b>🔒 {quest.title}</b> : <QuestTitle quest={quest} engine={engine} />}{chain(quest)}<span className="quest-reward"><i className="coin" />{quest.rewardCoins}</span></div>
      {goal ? <p className="quest-state">{goal}{quest.repeatType === 'DAILY' ? ' · 하루 한 번 받을 수 있어요' : quest.repeatType === 'UNLIMITED' ? ' · 여러 번 할 수 있어요' : ' · 한 번만 받을 수 있어요'}</p> : null}
      {locked ? <p className="quest-lock">먼저 '{locked.title}' 퀘스트를 끝내야 열려요</p> : null}
      {visit(quest) && !locked ? <Checkpoints quest={quest} run={null} engine={engine} /> : null}
      <Giver code={quest.code} engine={engine} />
    </li>
  );
}

function Done({ run, quest }) {
  return (
    <li className="done">
      <div className="quest-row"><b>{quest?.title || run.questCode}{chain(quest)}{run.attemptNo > 1 ? <small> · {run.attemptNo}번째</small> : null}</b><span className="quest-reward">+{run.rewardCoins}</span></div>
      <p className="quest-state">{day(run.claimedAt)} 완료</p>
    </li>
  );
}

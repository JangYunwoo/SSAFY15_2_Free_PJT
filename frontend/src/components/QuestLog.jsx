import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { questApi } from '../api/questApi.js';
import { questState, remaining } from '../game/storyQuest.js';

// 📖 퀘스트 수첩 (MVP 2, 서버 GET /api/v1/quests · /me/quest-runs): 보기 전용, 받기·보상은 NPC에게 말을 걸어서
//  HUD 📖 퀘스트 버튼·진행 표시를 누르거나 Q 키로 열고 Esc·Q 로 닫음 · ui.questLog = { tab }
//  잠김(선행 퀘스트)·완료(한 번만 하는 퀘스트)·남은 목표 장소는 서버의 퀘스트 정의와 실행 기록으로 계산
const TABS = [['active', '진행 중'], ['open', '받을 수 있음'], ['done', '완료']];
const ACTIVE = ['ACCEPTED', 'IN_PROGRESS', 'READY_TO_CLAIM'];

export default function QuestLog({ engine }) {
  const log = useUi((s) => s.questLog);
  if (!log || !engine) return null;
  return <Log engine={engine} tab={log.tab} />;
}

const why = (e) => (e?.status === 401 ? '로그인하면 볼 수 있어요. 시작 화면에서 로그인해 주세요.' : e?.message || '불러오지 못했어요');
const day = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`; };

function Log({ engine, tab }) {
  const [data, setData] = useState({ state: 'loading' }); // { state: loading | ok | error, quests, runs, error }
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const onKey = (e) => { if ((e.key === 'Escape' || e.code === 'KeyQ') && e.target.tagName !== 'INPUT') { e.preventDefault(); sfx.click(); engine.closeQuestLog(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  useEffect(() => {
    Promise.all([questApi.listQuests(), questApi.myQuestRuns()])
      .then(([q, r]) => alive.current && setData({ state: 'ok', quests: q || [], runs: r || [] }))
      .catch((e) => alive.current && setData({ state: 'error', error: why(e) }));
  }, []);

  const go = (k) => { if (tab !== k) { sfx.click(); engine.openQuestLog(k); } };
  let body;
  if (data.state === 'loading') body = <p className="bag-empty">수첩을 펴는 중…</p>;
  else if (data.state === 'error') body = <p className="bag-empty">{data.error}</p>;
  else {
    const byCode = Object.fromEntries(data.quests.map((q) => [q.code, q]));
    const active = data.runs.filter((r) => ACTIVE.includes(r.status));
    const states = data.quests.map((q) => ({ quest: q, ...questState(q, data.runs) }));
    const order = { open: 0, locked: 1 };
    const lists = {
      active: active.map((r) => <Active key={r.questRunId} run={r} quest={byCode[r.questCode]} engine={engine} />),
      open: states.filter((s) => s.state in order).sort((a, b) => order[a.state] - order[b.state])
        .map((s) => <Open key={s.quest.code} quest={s.quest} locked={s.state === 'locked' ? byCode[s.prerequisite] || { title: s.prerequisite } : null} engine={engine} />),
      done: data.runs.filter((r) => r.status === 'CLAIMED').sort((a, b) => String(b.claimedAt).localeCompare(String(a.claimedAt)))
        .map((r) => <Done key={r.questRunId} run={r} quest={byCode[r.questCode]} />),
    };
    const empty = { active: '진행 중인 퀘스트가 없어요. "받을 수 있음"에서 골라 보세요!', open: '지금 받을 수 있는 퀘스트를 모두 받았거나 끝냈어요.', done: '아직 끝낸 퀘스트가 없어요.' };
    body = lists[tab].length ? <ul className="quest-list">{lists[tab]}</ul> : <p className="bag-empty">{empty[tab]}</p>;
  }

  return (
    <div id="questLog" className="panel" role="dialog" aria-label="퀘스트 수첩">
      <div className="bag-head">
        <h2>📖 퀘스트 수첩</h2>
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeQuestLog(); }}>닫기</button>
      </div>
      <div className="auth-tabs" role="tablist">
        {TABS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`} onClick={() => go(k)}>{t}</button>)}
      </div>
      {body}
    </div>
  );
}

// 누가 주는지 + 지도에서 보기
function Giver({ code, engine }) {
  const g = engine.questGiver(code);
  if (!g) return null;
  return (
    <p className="quest-giver">
      <span>📍 {g.place} · {g.giver}</span>
      <button type="button" className="link-btn" onClick={() => { sfx.click(); engine.showOnMap(g.x, g.z, g.giver); }}>지도에서 보기</button>
    </p>
  );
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
          {left.has(c.code) && run ? <button type="button" className="link-btn" onClick={() => { sfx.click(); engine.showOnMap(c.position.x, c.position.z, c.label); }}>지도</button> : null}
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
    <li className={ready ? 'ready' : ''}>
      <div className="quest-row"><b>{quest?.title || run.questCode}{chain(quest)}</b><span className="quest-reward"><i className="coin" />{run.rewardCoins}</span></div>
      <div className="quest-progress"><i style={{ width: `${pct}%` }} /></div>
      <p className="quest-state">{state}</p>
      {visit(quest) && !ready ? <Checkpoints quest={quest} run={run} engine={engine} /> : null}
      <Giver code={run.questCode} engine={engine} />
    </li>
  );
}

function Open({ quest, locked, engine }) {
  const target = quest.objectiveConfig?.targetCount;
  const goal = visit(quest) ? quest.description : (target ? `목표: ${target}개 모아서 가져다주기` : quest.description);
  return (
    <li className={locked ? 'locked' : ''}>
      <div className="quest-row"><b>{locked ? '🔒 ' : ''}{quest.title}{chain(quest)}</b><span className="quest-reward"><i className="coin" />{quest.rewardCoins}</span></div>
      {goal ? <p className="quest-state">{goal}{quest.repeatType === 'UNLIMITED' ? ' · 여러 번 할 수 있어요' : ' · 한 번만 받을 수 있어요'}</p> : null}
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

import { useEffect, useRef, useState } from 'react';
import { ui, useUi, questCompleted } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { questApi, newKey } from '../api/questApi.js';
import { questState, remaining } from '../game/storyQuest.js';
import { QUEST_LOG_TABS } from '../game/questLogTabs.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';
import { englishContent, localizeQuest, localizeNpcName } from '../i18n/content.js';
import { npcApi } from '../api/npcApi.js';
import QuestAbandonDialog from './QuestAbandonDialog.jsx';

// 📖 퀘스트 수첩: 수락·진행·완료 장소 확인과 지도·길 안내·자동이동
//  HUD 📖 퀘스트 버튼·진행 표시를 누르거나 Q 키로 열고 Esc·Q 로 닫음 · ui.questLog = { tab }
//  잠김(선행 퀘스트)·완료(한 번만 하는 퀘스트)·남은 목표 장소는 서버의 퀘스트 정의와 실행 기록으로 계산
const ACTIVE = ['ACCEPTED', 'IN_PROGRESS', 'READY_TO_CLAIM'];

export default function QuestLog({ engine }) {
  const log = useUi((s) => s.questLog);
  const owner = useUi((s) => s.player?.id);
  if (!log || !engine) return null;
  return <Log key={owner || 'guest'} engine={engine} tab={log.tab} code={log.code} />;
}

const why = (e, t) => (e?.status === 401 ? t('questLogLoginRequired') : localizedErrorMessage(e, t, 'questLogLoadFailed'));

function Log({ engine, tab, code }) {
  const { language, t } = useI18n();
  const routineTab = ['daily', 'repeat'].includes(tab) ? tab : null;
  const [data, setData] = useState({ state: 'loading' }); // { state: loading | ok | error, quests, runs, error }
  const alive = useRef(true);
  const keys = useRef(new Map());
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [abandonTarget, setAbandonTarget] = useState(null);
  const abandoning = useRef(false);
  const requests = useUi((s) => s.npcRequests || []); // 받은 주민 부탁 (engine 이 주민 수첩으로 채움)
  useEffect(() => {
    if (!code || data.state !== 'ok') return;
    const item = [...document.querySelectorAll('[data-quest-code]')].find((el) => el.dataset.questCode === code);
    item?.scrollIntoView({ block: 'nearest' }); item?.focus({ preventScroll: true });
  }, [code, data, tab]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.defaultPrevented || e.target.closest?.('dialog')) return; if ((e.key === 'Escape' || e.code === 'KeyQ') && e.target.tagName !== 'INPUT') { e.preventDefault(); sfx.click(); engine.closeQuestLog(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  useEffect(() => {
    if (busy) return;
    let stopped = false;
    const load = () => Promise.all([questApi.listQuests(), questApi.myQuestRuns(), questApi.dailyBonus()])
      .then(([q, r, bonus]) => !stopped && alive.current && setData({ state: 'ok', quests: (q || []).map((quest) => localizeQuest(quest, language)), runs: r || [], bonus }))
      .catch((e) => !stopped && alive.current && setData({ state: 'error', error: e }));
    load();
    const timer = setInterval(load, 30000);
    return () => { stopped = true; clearInterval(timer); };
  }, [busy, language]);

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
      setData({ state: 'ok', quests: (quests || []).map((item) => localizeQuest(item, language)), runs: runs || [], bonus });
      setMessage(run ? t('questLogClaimed', { amount: result.grantedCoins }) : t('questLogAccepted'));
    } catch (error) {
      if (!alive.current) return;
      if (error.status && error.status < 500) keys.current.delete(action);
      setMessage(why(error, t));
    } finally { if (alive.current) setBusy(false); }
  };

  const abandon = async () => {
    if (!abandonTarget || abandoning.current || busy) return;
    const target = abandonTarget;
    const action = `abandon:${target.requestId || target.run.questRunId}`;
    if (!keys.current.has(action)) keys.current.set(action, newKey());
    abandoning.current = true; setBusy(true); setMessage('');
    try {
      if (target.requestId) await npcApi.abandonRequest(target.requestId);
      else await questApi.abandon(target.run.questRunId, keys.current.get(action));
      if (!alive.current) return;
      keys.current.delete(action);
      setAbandonTarget(null);
      // 서버에서 포기 성공 후에만 수첩/HUD의 활성 항목을 제거한다.
      if (target.requestId) ui.set({ npcRequests: (ui.get().npcRequests || []).filter((q) => q.requestId !== target.requestId) });
      else setData((old) => ({ ...old, runs: old.runs.map((r) => r.questRunId === target.run.questRunId ? { ...r, status: 'ABANDONED' } : r) }));
      setMessage(t('questLogAbandoned'));
      await engine.refreshQuests();
    } catch (error) {
      if (!alive.current) return;
      if (error.status && error.status < 500) keys.current.delete(action);
      setMessage(why(error, t));
    } finally { abandoning.current = false; if (alive.current) setBusy(false); }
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
      sfx.gold(); questCompleted({ title: t('questLogDailyComplete'), coins: result.grantedCoins, icon: '🎁' });
      const bonus = await questApi.dailyBonus();
      if (!alive.current) return;
      setData((old) => ({ ...old, bonus }));
      setMessage(t('questLogDailyClaimed', { amount: result.grantedCoins }));
    } catch (error) {
      if (!alive.current) return;
      if (error.status && error.status < 500) keys.current.delete(action);
      setMessage(why(error, t));
    } finally { if (alive.current) setBusy(false); }
  };

  const go = (k) => { if (tab !== k) { sfx.click(); engine.openQuestLog(k); } };
  let body;
  if (data.state === 'loading') body = <p className="bag-empty">{t('questLogLoading')}</p>;
  else if (data.state === 'error') body = <p className="bag-empty">{why(data.error, t)}</p>;
  else {
    const byCode = Object.fromEntries(data.quests.map((q) => [q.code, q]));
    const active = data.runs.filter((r) => ACTIVE.includes(r.status))
      .sort((a, b) => Number(a.status === 'READY_TO_CLAIM') - Number(b.status === 'READY_TO_CLAIM'));
    const states = data.quests.map((q) => ({ quest: q, ...questState(q, data.runs) }));
    const order = { open: 0, locked: 1 };
    const lists = {
      active: [...requests.map((q) => <NpcRequest key={q.code} quest={q} busy={busy} onAbandon={setAbandonTarget} />),
        ...active.map((r) => <Active key={r.questRunId} run={r} quest={byCode[r.questCode]} engine={engine} busy={busy} onAbandon={setAbandonTarget} />)],
      open: states.filter((s) => s.state in order).sort((a, b) => order[a.state] - order[b.state])
        .map((s) => <Open key={s.quest.code} quest={s.quest} locked={s.state === 'locked' ? byCode[s.prerequisite] || { title: s.prerequisite } : null} engine={engine} />),
      done: data.runs.filter((r) => r.status === 'CLAIMED').sort((a, b) => String(b.claimedAt).localeCompare(String(a.claimedAt)))
        .map((r) => <Done key={r.questRunId} run={r} quest={byCode[r.questCode]} />),
    };
    const empty = { active: t('questLogEmptyActive'), open: t('questLogEmptyOpen'), done: t('questLogEmptyDone') };
    if (routineTab) {
      const priority = (q) => ({ ready: 1, done: 2 }[questState(q, data.runs).state] || 0);
      const quests = data.quests.filter((q) => q.repeatType === (routineTab === 'daily' ? 'DAILY' : 'UNLIMITED') && (routineTab !== 'daily' || q.dailyAvailable !== false))
        .sort((a, b) => priority(a) - priority(b));
      body = <>
        {routineTab === 'daily' && data.bonus && <div className="quest-daily-bonus" role="group" aria-label={t('questLogDailyBonusAria')}>
          <span><b>{t('questLogDailyBonus', { amount: data.bonus.rewardCoins })}</b><small>{t('questLogDailyProgress', { current: data.bonus.completed, total: data.bonus.total })}</small></span>
          <button type="button" className="btn green" disabled={busy || !data.bonus.eligible} onClick={claimBonus}>{t(data.bonus.claimed ? 'questLogDailyBonusDone' : 'questLogDailyBonusClaim')}</button>
        </div>}
        <ul className="quest-list">{quests.map((q) => <Routine key={q.code} quest={q} runs={data.runs} engine={engine} busy={busy} act={act} onAbandon={setAbandonTarget} />)}</ul></>;
    } else body = lists[tab]?.length ? <ul className="quest-list">{lists[tab]}</ul> : <p className="bag-empty">{empty[tab]}</p>;
  }

  return (
    <div id="questLog" className="panel" role="dialog" aria-label={t('questLogAria')}>
      <div className="bag-head">
        <h2>{t('questLogTitle')}</h2>
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeQuestLog(); }}>{t('close')}</button>
      </div>
      <div className="auth-tabs quest-tabs" role="tablist" aria-label={t('questLogTabsAria')}>
        {QUEST_LOG_TABS.map(([k]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`} onClick={() => go(k)}>{t(`questLogTab${k[0].toUpperCase()}${k.slice(1)}`)}</button>)}
      </div>
      {message && <p className="quest-state" role="status">{message}</p>}
      {body}
      {abandonTarget && <QuestAbandonDialog title={abandonTarget.title} busy={busy} onCancel={() => setAbandonTarget(null)} onConfirm={abandon} error={message} />}
    </div>
  );
}

function Routine({ quest, runs, engine, busy, act, onAbandon }) {
  const { t } = useI18n();
  const [now, setNow] = useState(Date.now);
  const state = questState(quest, runs), run = state.run;
  const daily = quest.repeatType === 'DAILY', config = quest.objectiveConfig || {};
  const used = runs.filter((r) => r.status !== 'ABANDONED' && r.questCode === quest.code && (!quest.periodStart || Date.parse(r.acceptedAt) >= Date.parse(quest.periodStart) || Date.parse(r.claimedAt) >= Date.parse(quest.periodStart))).length;
  const latestClaim = runs.filter((r) => r.questCode === quest.code && r.claimedAt).map((r) => Date.parse(r.claimedAt)).sort((a,b) => b-a)[0];
  const waiting = config.cooldownSeconds && latestClaim && now < latestClaim + config.cooldownSeconds * 1000;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  const status = t(`questLogStatus${state.state[0].toUpperCase()}${state.state.slice(1)}`);
  return <li data-quest-code={quest.code} tabIndex={-1} className={`quest-routine-card ${state.state === 'ready' ? 'ready' : state.state === 'done' ? 'done' : ''}`}>
    <div className="quest-row"><QuestTitle quest={quest} run={run} engine={engine} /><span className="quest-reward">{t('questLogNyang', { amount: quest.rewardCoins })}</span></div>
    <div className="quest-routine-meta"><span className={`quest-status ${state.state}`}>{status}</span>{run && <strong>{run.currentCount}/{run.targetCount}</strong>}{!daily && <small>{config.dailyLimit ? t('questLogTodayCount', { used, limit: config.dailyLimit }) : t('questLogRepeatable')}</small>}</div>
    <p className="quest-state">{quest.description}</p>
    {run && <div className="quest-progress"><i style={{ width: `${Math.min(100, run.currentCount / Math.max(1, run.targetCount) * 100)}%` }} /></div>}
    <details className="quest-route-details"><summary>{t('questLogShowRoute')}</summary>
      <Giver code={quest.code} engine={engine} stage={t(state.state === 'ready' ? 'questLogRewardLocation' : 'questLogQuestLocation')} />
      {visit(quest) && state.state !== 'done' && state.state !== 'ready' && <Checkpoints quest={quest} run={run} engine={engine} />}
      {!visit(quest) && state.state === 'active' && <CollectionLocations code={quest.code} engine={engine} />}
    </details>
    {run && <AbandonButton busy={busy} onClick={() => onAbandon({ title: quest.title, run })} />}
    {state.state === 'ready' ? <button className="btn green" disabled={busy} onClick={() => act(quest, run)}>{t('questClaimReward')}</button>
      : state.state === 'active' ? null
      : state.state === 'done' ? null
      : state.state === 'locked' ? <p className="quest-lock">{t('questLogFinishPrerequisite')}</p>
      : <button className="btn green" disabled={busy || !!waiting} onClick={() => act(quest, null)}>{waiting ? t('questLogRetrySeconds', { seconds: Math.ceil((latestClaim + config.cooldownSeconds * 1000 - now) / 1000) }) : t('questLogAccept')}</button>}
  </li>;
}

// 누가 주는지 + 지도에서 보기
function Giver({ code, engine, stage }) {
  const { language, t } = useI18n();
  const g = engine.questGiver(code);
  if (!g) return null;
  const giver = localizeNpcName(g.giver, language) === g.giver && language === 'en' ? englishContent(g.giver, { language, code: g.code || g.giver, fallback: 'Quest giver' }) : localizeNpcName(g.giver, language);
  const place = englishContent(g.place, { language, code: g.place, fallback: 'Quest location' });
  return (
    <p className="quest-giver">
      <span>📍 {stage || t('questLogQuestLocation')}: {place} · {giver}</span>
      <LocationActions x={g.x} z={g.z} label={giver} engine={engine} />
    </p>
  );
}

function LocationActions({ x, z, label, engine }) {
  const { t } = useI18n();
  return <span className="quest-location-actions">
    <button type="button" className="link-btn" onClick={() => { sfx.click(); engine.showOnMap(x, z, label); }}>{t('questLogMap')}</button>
    <button type="button" className="link-btn" onClick={() => engine.guideQuestLocation(x, z, label)}>{t('questLogGuide')}</button>
    <button type="button" className="link-btn" onClick={() => engine.guideQuestLocation(x, z, label, true)}>{t('questLogAutoMove')}</button>
  </span>;
}

function QuestTitle({ quest, run, engine }) {
  const { t } = useI18n();
  const locate = () => {
    const active = run && run.status !== 'READY_TO_CLAIM';
    const checkpoint = active && remaining(quest, run)[0];
    const fruit = active && !visit(quest) && engine.questCollectLocations(quest.code)[0];
    const giver = engine.questGiver(quest.code);
    const target = checkpoint ? { ...checkpoint.position, label: checkpoint.label } : fruit || (giver && { ...giver, label: giver.giver });
    if (target) engine.showOnMap(target.x, target.z, target.label);
  };
  return <button type="button" className="link-btn" onClick={locate} title={t('questLogLocateTitle')}><b>{quest.title} 📍</b></button>;
}

const visit = (quest) => quest?.objectiveConfig?.type === 'VISIT';
function Chain({ quest }) { const { t } = useI18n(); return quest?.chainStep ? <small> · {t('questLogChainStep', { step: quest.chainStep })}</small> : null; }
function Attempt({ number }) { const { t } = useI18n(); return <small> · {t('questLogAttempt', { number })}</small>; }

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

function Active({ run, quest, engine, busy, onAbandon }) {
  const { language, t } = useI18n();
  const ready = run.status === 'READY_TO_CLAIM', pct = Math.min(100, (run.currentCount / run.targetCount) * 100);
  const rawGiver = engine.questGiver(run.questCode)?.giver;
  const giver = englishContent(rawGiver, { language, code: rawGiver, fallback: t('questLogGiver') }) || t('questLogGiver');
  const state = ready ? t(visit(quest) ? 'questLogVisitReady' : 'questLogCollectReady', { giver })
    : t(visit(quest) ? 'questLogVisitProgress' : 'questLogCollectProgress', { current: run.currentCount, target: run.targetCount });
  return (
    <li data-quest-code={run.questCode} tabIndex={-1} className={ready ? 'ready' : ''}>
      <span className={`quest-kind ${(quest?.repeatType || 'ONCE').toLowerCase()}`}>{t(quest?.repeatType === 'DAILY' ? 'questKindDaily' : quest?.repeatType === 'UNLIMITED' ? 'questKindRepeat' : 'questKindNormal')}</span>
      <div className="quest-row">{quest ? <QuestTitle quest={quest} run={run} engine={engine} /> : <b>{run.questCode}</b>}<Chain quest={quest} /><span className="quest-reward"><i className="coin" />{run.rewardCoins}</span></div>
      <div className="quest-progress"><i style={{ width: `${pct}%` }} /></div>
      <p className="quest-state">{state}</p>
      {visit(quest) && !ready ? <Checkpoints quest={quest} run={run} engine={engine} /> : null}
      {!visit(quest) && !ready && <CollectionLocations code={run.questCode} engine={engine} />}
      <Giver code={run.questCode} engine={engine} stage={t(ready ? 'questLogRewardLocation' : 'questLogQuestLocation')} />
      <AbandonButton busy={busy} onClick={() => onAbandon({ title: quest?.title || run.questCode, run })} />
    </li>
  );
}

// 받은 주민 부탁 한 줄 (수락한 [🙋 부탁 있어?]): 했으면 그 주민에게 다시 말 걸어 알리면 끝 (냥은 서버가 정함)
function NpcRequest({ quest, busy, onAbandon }) {
  const { language, t } = useI18n();
  const ready = quest.status === 'READY_TO_CLAIM';
  return (
    <li data-quest-code={quest.code} tabIndex={-1} className={ready ? 'ready' : ''}>
      <span className="quest-kind daily">{t('questKindRequest')}</span>
      <div className="quest-row"><b>{quest.icon} {englishContent(quest.title, { language, code: quest.code, fallback: 'Resident request' })}</b></div>
      <div className="quest-progress"><i style={{ width: `${ready ? 100 : 0}%` }} /></div>
      {quest.requestId && <AbandonButton busy={busy} onClick={() => onAbandon({ title: quest.title, requestId: quest.requestId })} />}
      <p className="quest-state">{englishContent(quest.next, { language, code: `${quest.code}_NEXT`, fallback: ready ? 'Return to the resident.' : 'Complete the resident’s request.' , overrides: { [`${quest.code}_NEXT`]: ready ? 'Return to the resident.' : 'Complete the resident’s request.' } })}</p>
    </li>
  );
}

function AbandonButton({ busy, onClick }) {
  const { t } = useI18n();
  return <div className="quest-abandon-action"><button type="button" className="quest-abandon-link" disabled={busy} onClick={onClick}>{t('questLogAbandon')}</button></div>;
}

function CollectionLocations({ code, engine }) {
  const { t } = useI18n();
  const locations = engine.questCollectLocations(code);
  return <div className="quest-state">{t('questLogCollectionArea')}
    {locations.length ? <ul className="quest-checks">{locations.map((p, i) => <li key={`${p.x}:${p.z}`}><span>{t('questLogCollectionSpot', { number: i + 1 })}</span><LocationActions {...p} engine={engine} /></li>)}</ul>
      : <p>{t('questLogCollectionWaiting')}</p>}
  </div>;
}

function Open({ quest, locked, engine }) {
  const { t } = useI18n();
  const target = quest.objectiveConfig?.targetCount;
  const goal = visit(quest) ? quest.description : (target ? t('questLogCollectGoal', { target }) : quest.description);
  return (
    <li className={locked ? 'locked' : ''}>
      <div className="quest-row">{locked ? <b>🔒 {quest.title}</b> : <QuestTitle quest={quest} engine={engine} />}<Chain quest={quest} /><span className="quest-reward"><i className="coin" />{quest.rewardCoins}</span></div>
      {goal ? <p className="quest-state">{goal}{t(quest.repeatType === 'DAILY' ? 'questLogOnceDaily' : quest.repeatType === 'UNLIMITED' ? 'questLogRepeatMany' : 'questLogOnce')}</p> : null}
      {locked ? <p className="quest-lock">{t('questLogLockedBy', { title: locked.title })}</p> : null}
      {visit(quest) && !locked ? <Checkpoints quest={quest} run={null} engine={engine} /> : null}
      <Giver code={quest.code} engine={engine} />
    </li>
  );
}

function Done({ run, quest }) {
  const { t, formatDate } = useI18n();
  const claimed = Number.isNaN(new Date(run.claimedAt).getTime()) ? '' : formatDate(new Date(run.claimedAt), { month: 'short', day: 'numeric' });
  return (
    <li className="done">
      <div className="quest-row"><b>{quest?.title || run.questCode}<Chain quest={quest} />{run.attemptNo > 1 ? <Attempt number={run.attemptNo} /> : null}</b><span className="quest-reward">+{run.rewardCoins}</span></div>
      <p className="quest-state">{t('questLogCompletedOn', { date: claimed })}</p>
    </li>
  );
}

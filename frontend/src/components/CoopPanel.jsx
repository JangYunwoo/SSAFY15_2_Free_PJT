import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { clock, timingProgress } from '../game/coopRules.js';
import { constructionAward } from '../game/coopTutorial.js';
import { useI18n } from '../i18n.js';

// coopRules.js 의 OUTCOME_TEXT · STAGE_NAMES 와 같은 순서 · 같은 한국어 (ko.js)
const OUTCOME_KEYS = { SUCCESS: 'coopOutcomeSuccess', TIMEOUT: 'coopOutcomeTimeout', ALL_LEFT: 'coopOutcomeAllLeft', SHIFT_COMPLETE: 'coopOutcomeShiftComplete' };
const STAGE_KEYS = ['coopStageFoundation', 'coopStageSteel', 'coopStageGlass', 'coopStageRoof', 'coopStageDone'];

// 🏗️ 협동 건설 퀘스트 창: 대기(참가자 · 준비) → 진행(진행도 · 남은 시간 · 재고 · 내 손) → 결과(보상 · 완공도)
// 값은 서버가 보낸 판을 coop.js 가 정리한 것 (ui.coop). 버튼은 서버 요청만 보냄
export default function CoopPanel({ engine }) {
  const { t } = useI18n();
  const c = useUi((s) => s.coop);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [shiftBusy,setShiftBusy]=useState(false);
  const [now,setNow]=useState(Date.now);
  const timing=!!(c?.skillGame&&c.status==='PLAYING'&&c.phase!=='ROOF'&&c.timingSlot);
  useEffect(()=>{if(!timing)return;setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),33);return()=>clearInterval(timer);},[timing,c?.timingSlot?.since]);
  if (!c) return null;
  const others = c.players.filter((p) => !p.me);
  const soloWaiting=!c.team&&c.status==='WAITING'&&c.players.length===1&&!!engine?.constructionSoloStart;
  const leaveButton = (playing) => (confirmLeave
    ? <span className="coop-confirm">{playing ? c.shiftMinutes?t('coopLeaveShift'):t('coopLeaveNoReward') : t('coopLeaveWaiting')}
      <button type="button" className="btn" onClick={() => { setConfirmLeave(false); engine?.coopLeave(); }}>{t('coopLeave')}</button>
      <button type="button" className="btn" onClick={() => setConfirmLeave(false)}>{t('coopCancel')}</button></span>
    : <button type="button" className="btn" onClick={() => setConfirmLeave(true)}>{t('coopLeave')}</button>);

  if (c.status === 'WAITING' || c.status === 'READY') {
    return (
      <div className="coop-panel" aria-label={t('coopWaitingAria')}>
        <b>🏗️ {c.siteName} · {t('coopWorkers', { count: c.players.length, max: c.maxPlayers })}</b>
        {c.team&&<p>{t('coopTeamTitle')}<br/>{t('coopTeamStages')}<br/><small>{t('coopTeamHelp')}</small></p>}
        {import.meta.env.DEV&&<a href="/construction-lab.html" target="_blank" rel="noreferrer">{t('coopLabLink')}</a>}
        {!soloWaiting&&c.shiftMinutes>0&&<fieldset className="coop-shifts"><legend>{c.host?t('coopShiftPick'):t('coopShiftHost')}</legend>
          <div>{c.shiftPlans.map(plan=><button type="button" key={plan.minutes} aria-pressed={c.shiftMinutes===plan.minutes} disabled={!c.host||shiftBusy} onClick={async()=>{if(shiftBusy)return;setShiftBusy(true);try{await engine?.coopShift(plan.minutes);}finally{setShiftBusy(false);}}}><b>{t('coopShiftPlan', { minutes: plan.minutes, stages: plan.stages||(plan.minutes+3) })}</b><span>{t('coopShiftMaxPay', { pay: plan.pay })}</span></button>)}</div>
          <small>{t('coopShiftHelp')}</small>
        </fieldset>}
        <ul className="coop-players">
          {c.players.map((p) => <li key={p.playerId} className={p.me ? 'me' : ''}>{p.ready ? '✅' : '⏳'} {p.nickname}{p.me ? t('casinoMeSuffix') : ''}{!p.online && <em>{t('coopDisconnected')}</em>}</li>)}
        </ul>
        <small>{c.status === 'READY' ? t('coopReadyCountdown', { count: c.countdown }) : c.players.length < c.minPlayers ? t('coopNeedPlayers', { count: c.minPlayers }) : c.players.length === 1 ? t('coopSoloOrFriends') : t('coopAllReady')}</small>
        <div className="coop-actions">
          {soloWaiting&&<button type="button" className="btn green" disabled={shiftBusy} onClick={async()=>{setShiftBusy(true);try{await engine.constructionSoloStart();}finally{setShiftBusy(false);}}}>{t('coopSoloStart')}</button>}
          {!soloWaiting&&<button type="button" disabled={shiftBusy} className="btn" onClick={() => engine?.coopReady(!c.me?.ready)}>{c.me?.ready ? t('coopUnready') : c.players.length === 1 && c.minPlayers === 1 ? t('coopStartShift') : t('coopReady')}</button>}
          {leaveButton(false)}
        </div>
      </div>
    );
  }

  if (c.status === 'PLAYING') {
    const pct = Math.round((c.progress??0)*100);
    const roof=c.skillGame&&c.phase==='ROOF';
    const celebrating=c.shiftMinutes>0&&c.phase==='CELEBRATE';
    return (
      <div className="coop-panel playing" aria-label={t('coopPlayingAria')}>
        <div className="coop-row"><b>🏗️ {celebrating?t('constructionLessonCompleteTitle'):c.buildStage?`${c.buildStage.index+1} / ${c.buildStage.count} · ${c.buildStage.name}`:roof?t('coopRoofStep'):c.skillGame?t('coopBuildStep', { done: c.assembled, goal: c.goal-1 }):t('coopAssembled', { done: c.assembled, goal: c.goal })}</b><span className="coop-time">⏱ {clock(c.left)}</span></div>
        {c.shiftMinutes>0&&<div className="coop-wage"><b>{t('coopShiftWage', { minutes: c.shiftMinutes, pay: c.me?.earnedBase||0 })}</b><small>{t('coopShiftProjected', { pay: c.me?.projectedPay||0, count: c.completedRounds })}</small></div>}
        {c.buildStage&&<ol className="coop-build-stages" aria-label={t('coopStageOrderAria')}>{c.buildStages.map((name,index)=><li key={name} className={celebrating||index<c.buildStage.index?'done':index===c.buildStage.index?'current':''} aria-current={!celebrating&&index===c.buildStage.index?'step':undefined}>{index+1}. {name}</li>)}</ol>}
        {celebrating?<p>{c.tourLeft>0?t('coopTour', { count: c.tourLeft }):t('coopTourDone')}</p>:<>
        <div className="coop-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
        <small>{roof?t('coopRoofHold', { pct: Math.round(c.roofProgress*100) }):c.skillGame?t('coopSkillFlow'):`${t(STAGE_KEYS[Math.min(4, Math.floor(pct / 25))])} · ${pct}%`}</small>
        {c.buildStage&&!roof&&<small>{t('coopStageProgress', { done: c.buildStage.completed, total: c.buildStage.total, pct })}</small>}
        {timing&&<div className="coop-timing">
          <b>{t('coopTimingCue')}</b>
          <div className="coop-timing-track" role="progressbar" aria-label={t('coopTimingAria')} aria-valuenow={Math.round(timingProgress(c.timingSlot,c.serverOffset,now)*100)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{left:`${timingProgress(c.timingSlot,c.serverOffset,now)*100}%`}}/>
          </div><small>{t('coopTimingLegend')}</small>
          <button type="button" className="btn green" onClick={()=>engine?.coopStrike()}>{t('coopTimingButton')}</button>
        </div>}
        {roof&&<div className="coop-bar" role="progressbar" aria-label={t('coopRoofAria')} aria-valuenow={Math.round(c.roofProgress*100)} aria-valuemin={0} aria-valuemax={100}><i style={{width:`${c.roofProgress*100}%`}}/></div>}
        {c.skillGame&&<div className={`coop-support${c.boostLeft>0?' active':''}`}>
          <span>🏗️ {t('coopCrane')} <b>{c.boostCharges}/2</b>{c.boostLeft>0?t('coopBoosting', { count: c.boostLeft }):''}</span>
          {roof?<button type="button" className="btn green" disabled={!c.boostCharges||c.boostLeft>0||!c.slots.some(s=>s.by===c.me?.playerId)} onClick={()=>engine?.coopStrike()}>{t('coopUseCrane')}</button>:<small>{t('coopCraneHelp')}</small>}
        </div>}
        {!roof&&!timing&&<>
        <div className={`coop-chain${c.combo ? ' active' : ''}`}>
          {c.combo ? <><b>{t('coopCombo', { count: c.combo })}</b><span>{t('coopComboDetail', { pct: Math.min(3,c.combo)*10, count: c.comboLeft })}</span></> : <span>{t('coopComboHint')}</span>}
        </div>
        <div className="coop-row"><span>{t('coopCarrying', { count: c.me?.carry ?? 0, max: c.carryMax })}</span><span>{t('coopMyScore', { score: c.me?.score ?? 0 })}</span></div>
        <div className="coop-row">{c.slots.map(s=><span key={s.slot}>{t('coopSlot', { number: s.slot+1 })} · {s.by?t('coopSlotAssembling'):t('coopSlotStock', { stock: s.stock, required: s.required })}</span>)}</div>
        </>}
        <ul className="coop-players small">
          {others.map((p) => <li key={p.playerId}>{p.nickname} ⭐{p.score}{p.left !== 'NONE' ? <em>{t('coopLeft')}</em> : !p.online ? <em>{t('coopReconnectWait', { count: p.grace })}</em> : null}</li>)}
        </ul>
        <small>{roof?t('coopHelpRoof'):c.skillGame?t('coopHelpSkill'):t('coopHelpBasic')}</small>
        </>}
        <div className="coop-actions">{leaveButton(true)}</div>
      </div>
    );
  }

  if (c.status === 'FINISHED') {
    const mine = c.myResult;
    const award=c.skillGame?constructionAward(c):null;
    return (
      <div className="coop-panel result" aria-label={t('coopResultAria')}>
        <b>🏗️ {OUTCOME_KEYS[c.outcome] ? t(OUTCOME_KEYS[c.outcome]) : t('coopOutcomeEnd')}</b>
        {award&&<div className="coop-award"><strong>{'★'.repeat(award.stars)}{'☆'.repeat(3-award.stars)} {award.title}</strong><small>{t('coopAwardTeam', { perfect: award.perfect, good: award.good, misses: award.misses })}</small><small>{t('coopAwardMine', { perfect: c.me?.perfect||0, boost: c.me?.boostUsed||0 })}</small></div>}
        <span>{c.shiftMinutes?t('coopShiftOver', { minutes: c.shiftMinutes }):c.outcome === 'SUCCESS' ? t('coopSuccessText') : t('coopEndedText')}</span>
        <ul className="coop-players">
          {c.results.map((r) => <li key={r.playerId} className={r.me ? 'me' : ''}>{r.nickname}{r.me ? t('casinoMeSuffix') : ''} · ⭐{r.score} · {r.amount > 0 ? `${t('casinoNyangAmount', { amount: r.amount })}${r.pay === 'PENDING' ? t('coopPaying') : ''}` : r.left === 'VOLUNTARY' ? t('coopLeftEarly') : t('casinoNyangAmount', { amount: 0 })}</li>)}
        </ul>
        {mine && <small>{t('coopMyReward', { amount: mine.amount })}</small>}
        <div className="coop-actions"><button type="button" className="btn green" onClick={() => engine?.coopClose()}>{t('close')}</button></div>
      </div>
    );
  }
  return null;
}

import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { OUTCOME_TEXT, STAGE_NAMES, clock, timingProgress } from '../game/coopRules.js';
import { constructionAward } from '../game/coopTutorial.js';

// 🏗️ 협동 건설 퀘스트 창: 대기(참가자 · 준비) → 진행(진행도 · 남은 시간 · 재고 · 내 손) → 결과(보상 · 완공도)
// 값은 서버가 보낸 판을 coop.js 가 정리한 것 (ui.coop). 버튼은 서버 요청만 보냄
export default function CoopPanel({ engine }) {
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
    ? <span className="coop-confirm">{playing ? c.shiftMinutes?'완료한 작업분만 정산해요. 장기 근무 추가금은 제외돼요.':'지금 나가면 내 보상이 없어요.' : '대기에서 나갈까요?'}
      <button type="button" className="btn" onClick={() => { setConfirmLeave(false); engine?.coopLeave(); }}>나가기</button>
      <button type="button" className="btn" onClick={() => setConfirmLeave(false)}>취소</button></span>
    : <button type="button" className="btn" onClick={() => setConfirmLeave(true)}>나가기</button>);

  if (c.status === 'WAITING' || c.status === 'READY') {
    return (
      <div className="coop-panel" aria-label="공사 대기">
        <b>🏗️ {c.siteName} · 일꾼 {c.players.length}/{c.maxPlayers}</b>
        {c.team&&<p>2~4인 협동 건설 · 6단계<br/>기초 → 하부 철골 → 상부 철골 → 유리 → 지붕 조립 → 지붕 설치<br/><small>운반과 조립을 나눠 맡아 보세요. 공정마다 인원 수만큼 작업하고, 마지막에는 함께 지붕을 올려요. 제한 시간 10분.</small></p>}
        {import.meta.env.DEV&&<a href="/construction-lab.html" target="_blank" rel="noreferrer">🧪 크레인·협동·설비 로컬 테스트 열기</a>}
        {!soloWaiting&&c.shiftMinutes>0&&<fieldset className="coop-shifts"><legend>{c.host?'근무 시간을 골라 주세요':'방장이 선택한 근무 시간'}</legend>
          <div>{c.shiftPlans.map(plan=><button type="button" key={plan.minutes} aria-pressed={c.shiftMinutes===plan.minutes} disabled={!c.host||shiftBusy} onClick={async()=>{if(shiftBusy)return;setShiftBusy(true);try{await engine?.coopShift(plan.minutes);}finally{setShiftBusy(false);}}}><b>{plan.minutes}분 · {plan.stages||(plan.minutes+3)}단계</b><span>최대 {plan.pay}냥</span></button>)}</div>
          <small>한 근무에 한 건물만 지어요. 긴 시간을 고르면 공정과 작업량이 늘어나요. 완료한 작업만큼 급여가 쌓이고 퍼펙트 성과급도 받아요. 시간 변경 시 모두 다시 준비해요.</small>
        </fieldset>}
        <ul className="coop-players">
          {c.players.map((p) => <li key={p.playerId} className={p.me ? 'me' : ''}>{p.ready ? '✅' : '⏳'} {p.nickname}{p.me ? ' (나)' : ''}{!p.online && <em> · 연결 끊김</em>}</li>)}
        </ul>
        <small>{c.status === 'READY' ? `준비 완료! ${c.countdown}초 뒤 시작해요` : c.players.length < c.minPlayers ? `${c.minPlayers}명 이상 모이면 시작할 수 있어요` : c.players.length === 1 ? '혼자 시작하거나 친구들과 함께 지을 수 있어요' : '모두 준비하면 시작해요'}</small>
        <div className="coop-actions">
          {soloWaiting&&<button type="button" className="btn green" disabled={shiftBusy} onClick={async()=>{setShiftBusy(true);try{await engine.constructionSoloStart();}finally{setShiftBusy(false);}}}>건설 게임 · 혼자 시작</button>}
          {!soloWaiting&&<button type="button" disabled={shiftBusy} className="btn" onClick={() => engine?.coopReady(!c.me?.ready)}>{c.me?.ready ? '준비 취소' : c.players.length === 1 && c.minPlayers === 1 ? '기존 근무 시작' : '협동 준비'}</button>}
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
      <div className="coop-panel playing" aria-label="공사 진행">
        <div className="coop-row"><b>🏗️ {celebrating?'서울아레나 한 동 완공!':c.buildStage?`${c.buildStage.index+1} / ${c.buildStage.count} · ${c.buildStage.name}`:roof?'2 / 2 · 지붕 올리기':c.skillGame?`1 / 2 · 시공 ${c.assembled}/${c.goal-1}`:`조립 ${c.assembled}/${c.goal}`}</b><span className="coop-time">⏱ {clock(c.left)}</span></div>
        {c.shiftMinutes>0&&<div className="coop-wage"><b>{c.shiftMinutes}분 근무 · 쌓인 기본급 {c.me?.earnedBase||0}냥</b><small>지금 작업량 기준 만기 예상 {c.me?.projectedPay||0}냥 · 완공 {c.completedRounds}동</small></div>}
        {c.buildStage&&<ol className="coop-build-stages" aria-label="한 건물의 공정 순서">{c.buildStages.map((name,index)=><li key={name} className={celebrating||index<c.buildStage.index?'done':index===c.buildStage.index?'current':''} aria-current={!celebrating&&index===c.buildStage.index?'step':undefined}>{index+1}. {name}</li>)}</ol>}
        {celebrating?<p>{c.tourLeft>0?`완공한 건물을 감상해요 · ${c.tourLeft}초`:'한 건물의 공사가 모두 끝났어요. 자유롭게 둘러보며 근무 종료 정산을 기다리세요.'}</p>:<>
        <div className="coop-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
        <small>{roof?`함께 E를 유지해요 · ${Math.round(c.roofProgress*100)}%`:c.skillGame?'자재 운반 → 타이밍 조립 → 마지막 지붕 설치':`${STAGE_NAMES[Math.min(4, Math.floor(pct / 25))]} · ${pct}%`}</small>
        {c.buildStage&&!roof&&<small>현재 공정 {c.buildStage.completed}/{c.buildStage.total} · 건물 전체 {pct}%</small>}
        {timing&&<div className="coop-timing">
          <b>초록에서 E / Space!</b>
          <div className="coop-timing-track" role="progressbar" aria-label="조립 타이밍" aria-valuenow={Math.round(timingProgress(c.timingSlot,c.serverOffset,now)*100)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{left:`${timingProgress(c.timingSlot,c.serverOffset,now)*100}%`}}/>
          </div><small>노랑 GOOD · 초록 PERFECT · 나머지 MISS</small>
          <button type="button" className="btn green" onClick={()=>engine?.coopStrike()}>타이밍 맞추기</button>
        </div>}
        {roof&&<div className="coop-bar" role="progressbar" aria-label="지붕 설치" aria-valuenow={Math.round(c.roofProgress*100)} aria-valuemin={0} aria-valuemax={100}><i style={{width:`${c.roofProgress*100}%`}}/></div>}
        {c.skillGame&&<div className={`coop-support${c.boostLeft>0?' active':''}`}>
          <span>🏗️ 크레인 지원 <b>{c.boostCharges}/2</b>{c.boostLeft>0?` · 가속 중 ${c.boostLeft}초`:''}</span>
          {roof?<button type="button" className="btn green" disabled={!c.boostCharges||c.boostLeft>0||!c.slots.some(s=>s.by===c.me?.playerId)} onClick={()=>engine?.coopStrike()}>지원 사용 · Space</button>:<small>퍼펙트를 맞히면 충전! 마지막 지붕 설치에 써요.</small>}
        </div>}
        {!roof&&!timing&&<>
        <div className={`coop-chain${c.combo ? ' active' : ''}`}>
          {c.combo ? <><b>⚡ 연속 시공 ×{c.combo}</b><span>조립 시간 {Math.min(3,c.combo)*10}% 단축 · {c.comboLeft}초 남음</span></> : <span>25초 안에 다음 조립을 마치면 연속 시공! 최대 30% 빨라져요</span>}
        </div>
        <div className="coop-row"><span>🪵 운반 중 {c.me?.carry ?? 0}/{c.carryMax}</span><span>⭐ 내 기여 {c.me?.score ?? 0}</span></div>
        <div className="coop-row">{c.slots.map(s=><span key={s.slot}>작업 {s.slot+1} · {s.by?'조립 중':`자재 ${s.stock}/${s.required}`}</span>)}</div>
        </>}
        <ul className="coop-players small">
          {others.map((p) => <li key={p.playerId}>{p.nickname} ⭐{p.score}{p.left !== 'NONE' ? <em> · 나감</em> : !p.online ? <em> · 재접속 대기 ({p.grace}초)</em> : null}</li>)}
        </ul>
        <small>{roof?'앞쪽 작업 지점에서 E를 길게 눌러요. 함께 작업하면 더 빨라요. 혼자도 가능해요.':c.skillGame?'E로 조립을 시작한 뒤 초록 구간에서 E / Space! 미스하면 자재를 돌려받아요.':'자재를 작업 지점으로 가져가 E로 놓고, E를 길게 눌러 조립해요.'}</small>
        </>}
        <div className="coop-actions">{leaveButton(true)}</div>
      </div>
    );
  }

  if (c.status === 'FINISHED') {
    const mine = c.myResult;
    const award=c.skillGame?constructionAward(c):null;
    return (
      <div className="coop-panel result" aria-label="공사 결과">
        <b>🏗️ {OUTCOME_TEXT[c.outcome] || '공사 끝'}</b>
        {award&&<div className="coop-award"><strong>{'★'.repeat(award.stars)}{'☆'.repeat(3-award.stars)} {award.title}</strong><small>팀 PERFECT {award.perfect} · GOOD {award.good} · MISS {award.misses}</small><small>내 퍼펙트 {c.me?.perfect||0}회 · 크레인 지원 {c.me?.boostUsed||0}회</small></div>}
        <span>{c.shiftMinutes?`${c.shiftMinutes}분 근무가 끝났어요. 완료한 작업으로 급여와 성과급을 정산했어요.`:c.outcome === 'SUCCESS' ? '서울아레나 완공! 카메라가 건물을 한 바퀴 둘러본 뒤 공사 전 모습으로 돌아가요. 닫기를 누르면 감상을 마쳐요.' : '공사가 종료되어 건물이 공사 전 모습으로 돌아갔어요.'}</span>
        <ul className="coop-players">
          {c.results.map((r) => <li key={r.playerId} className={r.me ? 'me' : ''}>{r.nickname}{r.me ? ' (나)' : ''} · ⭐{r.score} · {r.amount > 0 ? `${r.amount}냥${r.pay === 'PENDING' ? ' (지급 중)' : ''}` : r.left === 'VOLUNTARY' ? '먼저 나감' : '0냥'}</li>)}
        </ul>
        {mine && <small>내 보상: {mine.amount}냥</small>}
        <div className="coop-actions"><button type="button" className="btn green" onClick={() => engine?.coopClose()}>닫기</button></div>
      </div>
    );
  }
  return null;
}

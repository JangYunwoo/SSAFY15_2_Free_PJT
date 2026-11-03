import { playCasinoSound } from '../../game/casinoSounds.js';
import '../../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { casinoLoungeApi } from '../../api/casinoLoungeApi.js';
import { newKey } from '../../api/v1.js';
import { pendingStorageKey, requireSamePlayer, loadOwnedPending } from './pending.js';
import { createPracticeService } from '../../game/casinoLounge/practice.js';
import { rouletteColor, validateBets } from '../../game/casinoLounge/rules.js';
import '../../styles/casino-lounge.css';
import '../../styles/casino-obsidian.css';
import './lounge-presentation.css';
import { ObsidianCard, ObsidianWheel } from './ObsidianArt.jsx';
import Dice3D from './Dice3D.jsx';
import { cardPose } from './motion.js';
import { canChooseLoungeGame, loungeRoundAfterCommand } from '../../game/casinoLoungeEntry.js';

const GAMES = {
  sicbo: { name: '식보', en: 'SIC BO', description: '주사위 3개의 결과를 예측하세요.', time: '10~20초', color: '#e8ae56' },
  roulette: { name: '룰렛', en: 'ROULETTE', description: '공이 멈출 숫자와 색을 선택하세요.', time: '15~25초', color: '#d77789' },
  baccarat: { name: '바카라', en: 'BACCARAT', description: '플레이어와 뱅커 중 승리할 쪽을 선택하세요.', time: '10~20초', color: '#75b6e1' },
  blackjack: { name: '블랙잭 (1인)', en: 'BLACKJACK SOLO', description: '21을 넘지 않고 딜러를 이기세요.', time: '20~45초', color: '#78c8a3' },
};
const LOBBY_GAMES = {
  ...Object.fromEntries(Object.entries(GAMES).map(([id, game], sprite) => [id, { ...game, sprite, currency: '카지노 칩 · 1인 플레이' }])),
  poker: { name: '텍사스 홀덤', en: 'TEXAS HOLD’EM', description: '내 카드와 공유 카드로 가장 강한 패를 완성하세요.', time: '60~180초', timeout: '30초', color: '#deb578', sprite: 2, external: true, currency: '최대 6명' },
  'blackjack-table': { name: '블랙잭 (테이블)', en: 'BLACKJACK TABLE', description: '같은 테이블에 앉아 딜러와 승부하세요.', time: '30~90초', timeout: '25초', color: '#86c5ae', sprite: 3, external: true, currency: '최대 6명' },
};
const CHIPS = [100, 200, 500, 1000];
const amount = (n) => Number(n ?? 0).toLocaleString('ko-KR');
const signed = (n) => `${n > 0 ? '+' : ''}${amount(n)}`;
const RULES = {
  sicbo: ['주사위 3개는 각각 1~6이 같은 확률로 나옵니다.', '소 4~10 · 대 11~17 · 홀 · 짝은 1:1. 트리플이면 네 영역 모두 패배합니다.', '아무 트리플 30:1. 숫자는 1개 / 2개 / 3개 등장에 따라 1:1 / 2:1 / 3:1입니다.'],
  roulette: ['0이 하나인 유럽식 룰렛입니다. 37개 숫자의 확률은 같습니다.', '단일 숫자 35:1. 빨강·검정, 홀·짝, 낮음·높음은 1:1. 12개 구간은 2:1입니다.', '0은 초록색이며 단일 숫자 0만 적중합니다. 경계선 베팅은 없습니다.'],
  baccarat: ['8덱을 매 경기 새로 섞습니다. 플레이어는 내 카드가 아니라 베팅 대상 핸드의 이름입니다.', 'A=1, 2~9=숫자, 10·J·Q·K=0. 합계의 일의 자리로 비교합니다.', '최초 8 또는 9는 내추럴입니다. 그 외 플레이어는 0~5에 추가하고 6~7에 멈춥니다.', '플레이어가 서면 뱅커는 0~5에 추가합니다. 플레이어가 추가하면 뱅커 0~2는 항상 추가, 3은 세 번째 카드가 8일 때만 멈춤, 4는 2~7, 5는 4~7, 6은 6~7에 추가, 7은 멈춥니다.', '플레이어 1:1, 뱅커 0.95:1, 타이 8:1. 타이면 플레이어·뱅커 원금을 반환합니다.'],
  blackjack: ['6덱을 매 경기 새로 섞습니다. A는 1 또는 11, J·Q·K는 10입니다.', '딜러는 소프트 17을 포함해 17 이상에서 멈춥니다. 공개 카드가 A나 10점이면 먼저 블랙잭을 확인합니다.', '최초 두 장의 A+10점만 블랙잭입니다. 블랙잭 3:2, 일반 승리 1:1, 무승부는 원금 반환입니다.', '더블은 최초 두 장에서만 가능합니다. 최초 베팅과 같은 금액을 더 걸고 한 장만 받은 뒤 멈춥니다.', '21이면 자동 멈춤, 21 초과면 즉시 패배합니다. 스플릿·보험·서렌더는 없습니다. 나가면 미완료 행동은 스탠드로 정산합니다.'],
};
function score(cards, baccarat = false) {
  let total = 0, aces = 0;
  for (const c of cards) { const r = c % 13; total += baccarat ? r === 12 ? 1 : r >= 8 ? 0 : r + 2 : r === 12 ? 11 : Math.min(r + 2, 10); if (r === 12) aces++; }
  if (baccarat) return total % 10;
  while (total > 21 && aces-- > 0) total -= 10;
  return total;
}
function summary(round) {
  if (!round) return '아직 기록이 없어요';
  const v = round.visible;
  if (round.game === 'sicbo') { const sum = v.dice.reduce((a, b) => a + b, 0), triple = new Set(v.dice).size === 1; return `${v.dice.join(' · ')} = ${sum} / ${triple ? '트리플' : `${sum < 11 ? '소' : '대'} · ${sum % 2 ? '홀' : '짝'}`}`; }
  if (round.game === 'roulette') return v.number === 0 ? '0 / 초록' : `${v.number} / ${rouletteColor(v.number) === 'red' ? '빨강' : '검정'} / ${v.number % 2 ? '홀' : '짝'}`;
  if (round.game === 'baccarat') { const p = score(v.playerCards, true), b = score(v.bankerCards, true); return `${p === b ? '타이' : p > b ? '플레이어 승리' : '뱅커 승리'} / ${p} : ${b}`; }
  return `${v.playerCards?.length === 2 && score(v.playerCards) === 21 ? '내추럴 블랙잭 · ' : score(v.playerCards) === 21 ? '일반 21 · ' : ''}${round.net > 0 ? '승리' : round.net < 0 ? '패배' : '무승부'} / 내 ${score(v.playerCards)} · 딜러 ${score(v.dealerCards)}`;
}
export function WalletDisplay({ balance, practice }) { return <div className="cl-wallet" data-testid="lounge-wallet"><img src="/assets/casino-chip-red-45deg.png" alt="" /><span><small>{practice ? '연습용 칩' : '카지노 칩'}</small><strong>{amount(balance)}</strong></span></div>; }
export function ChipSelector({ selected, onSelect, disabled }) { return <div className="cl-chips" aria-label="칩 단위 선택">{CHIPS.map((value, i) => <button key={value} data-testid={`chip-${value}`} className={`cl-chip chip-${i}${selected === value ? ' selected' : ''}`} aria-pressed={selected === value} disabled={disabled} onClick={() => onSelect(value)}><span>{amount(value)}</span>{selected === value && <b aria-hidden="true">✓</b>}</button>)}</div>; }
export function RecentResults({ rounds }) { return <section className="cl-history"><h3>최근 3경기</h3>{rounds?.length ? rounds.slice(0, 3).map((r, i) => <article key={r.id}><small>{['직전 경기', '2경기 전', '3경기 전'][i]}</small><p>{summary(r)}</p><strong className={r.net > 0 ? 'profit' : r.net < 0 ? 'loss' : ''}>{signed(r.net)} 칩</strong></article>) : <p>첫 경기를 시작해 보세요.</p>}</section>; }
export function ResultPanel({ round, onRepeat, onNew, onOther, onExit }) { return <section className="cl-result" data-testid="round-result" data-round-id={round.id} data-wager={round.wagerTotal} data-payout={round.payoutTotal} data-net={round.net} aria-live="polite"><small>이번 경기 결과</small><h2>{summary(round)}</h2><div className="cl-settlement"><div>베팅 합계<strong>{amount(round.wagerTotal)}</strong></div><div>총 지급액<strong>{amount(round.payoutTotal)}</strong></div><div>{round.net > 0 ? '순이익' : round.net < 0 ? '순손실' : '무승부'}<strong className={round.net > 0 ? 'profit' : round.net < 0 ? 'loss' : ''}>{signed(round.net)}</strong></div><div>정산 후 잔액<strong>{amount(round.balanceAfter)}</strong></div></div><div className="cl-result-footer"><details><summary>영역별 정산 보기</summary>{round.settlement?.map((s) => <p key={s.target}>{s.target} · 베팅 {amount(s.wager)} · 지급 {amount(s.payout)} · 손익 {signed(s.net)}</p>)}</details><div className="cl-result-actions"><button onClick={onRepeat}>같은 베팅 불러오기</button><button data-testid="new-bet" onClick={onNew}>새 베팅</button><button data-testid="other-game" onClick={onOther}>다른 게임</button><button onClick={onExit}>나가기</button></div></div></section>; }
const Card = ObsidianCard;
function BetArea({ target, label, odds, bets, onBet, disabled, winning = false, color }) { const total = bets.filter(b => b.target === target).reduce((a, b) => a + b.amount, 0); return <button className={`cl-bet${total ? ' has-bet' : ''}${winning ? ' hit' : ''} ${color || ''}`} data-target={target} data-testid={`bet-${target}`} disabled={disabled} onClick={() => onBet(target)}><span>{label}</span>{odds && <small>{odds}</small>}{total > 0 && <b className="cl-bet-stack">● {amount(total)}</b>}{winning && <em>✓ 적중</em>}</button>; }
export function SicBoTable({ round, animating, motionProgress=1, ...betProps }) { const dice = round?.visible.dice || [1, 3, 5]; return <><div className={`cl-dome${animating ? ' shaking' : ''}`}><Dice3D dice={dice} progress={motionProgress} roundId={round?.id||'idle'}/><p>{animating ? '주사위를 흔들고 있어요' : round ? summary(round) : '세 개의 주사위, 나의 선택'}</p></div><div className="cl-bet-grid sicbo">{[['small','소','4~10 · 1:1'],['big','대','11~17 · 1:1'],['odd','홀','트리플 제외 · 1:1'],['even','짝','트리플 제외 · 1:1'], ...[1,2,3,4,5,6].map(n=>[`number:${n}`,String(n),'1~3:1']),['triple','아무 트리플','30:1']].map(([target,label,odds])=><BetArea key={target} {...betProps} target={target} label={label} odds={odds} winning={!animating && round?.settlement?.some(s=>s.target===target&&s.payout>0)} />)}</div></>; }
export function RouletteTable({ round, animating, motionProgress=1, ...betProps }) {
  return <div className="cl-roulette-layout"><div className="cl-wheel-wrap"><ObsidianWheel round={round} animating={animating} motionProgress={motionProgress}/><p>{animating ? '공이 멈출 때까지…' : round ? summary(round) : '싱글제로 · 37개 숫자'}</p><div className="cl-zero-bet"><BetArea {...betProps} target="number:0" label="0" color="green" odds="35:1" winning={!animating&&round?.visible.number===0}/></div></div><div><div className="cl-number-panel" role="group" aria-label="숫자 선택 · 단일 숫자 35:1"><div className="cl-number-grid">{Array.from({length:36},(_,i)=>i+1).map(n=><BetArea {...betProps} key={n} target={`number:${n}`} label={String(n)} color={rouletteColor(n)} winning={!animating&&round?.visible.number===n}/>)}</div></div><div className="cl-bet-grid roulette">{[['red','빨강','1:1'],['black','검정','1:1'],['odd','홀','1:1'],['even','짝','1:1'],['low','1~18','1:1'],['high','19~36','1:1'],['dozen:1','1~12','2:1'],['dozen:2','13~24','2:1'],['dozen:3','25~36','2:1']].map(([target,label,odds])=><BetArea {...betProps} key={target} target={target} label={label} odds={odds} winning={!animating&&round?.settlement?.some(s=>s.target===target&&s.payout>0)}/>)}</div></div></div>;
}
export function BaccaratTable({ round, animating, motionProgress=1, ...betProps }) {
  const v=round?.visible,p=v?.playerCards||[],b=v?.bankerCards||[],total=p.length+b.length||4;
  const pose=(order,c)=>cardPose(motionProgress,order,total,{hidden:c==null});
  const po=[0,2,4],bo=[1,3,p.length===3?5:4];
  const shownP=p.filter((c,i)=>pose(po[i],c).visible),shownB=b.filter((c,i)=>pose(bo[i],c).visible);
  return <><div className="cl-hands">{[[p,'PLAYER','플레이어',po,shownP],[b,'BANKER','뱅커',bo,shownB]].map(([cards,en,name,orders,shown])=><section key={en}><h3>{en} <small>{name}</small></h3><div className="cl-card-row">{(cards.length?cards:[null,null]).map((c,i)=><Card key={`${round?.id||'idle'}-${en}-${i}`} value={c} index={`${en}-${i}`} pose={pose(orders[i],c)} hidden={c==null}/>)}</div><strong>{shown.length?score(shown,true):'—'}</strong></section>)}</div>{animating&&motionProgress>.6&&(p.length===3||b.length===3)&&<p className="cl-stage-note">규칙에 따라 한 장 추가</p>}<div className="cl-bet-grid baccarat">{[['player','플레이어','1:1'],['tie','타이','8:1'],['banker','뱅커','0.95:1']].map(([target,label,odds])=><BetArea {...betProps} key={target} target={target} label={label} odds={odds} winning={!animating&&round?.settlement?.some(s=>s.target===target&&s.payout>0)}/>)}</div></>;
}
export function BlackjackTable({ round, animating, motionProgress=1, animationFrom, onAction, busy, balance, ...betProps }) {
  const v=round?.visible,p=v?.playerCards||[],d=v?.dealerCards||[],active=round?.state==='PLAYING';
  const previousP=animationFrom?.playerCards?.length||0,previousD=animationFrom?.dealerCards?.length||0;
  const newlyP=p.length-previousP,newlyD=d.length-previousD,total=Math.max(1,newlyP+newlyD);
  const pose=(hand,i,c)=>{const old=hand==='p'?previousP:previousD;const order=animationFrom?(hand==='p'?i-old:newlyP+i-old):(hand==='p'?i*2:i*2+1);return cardPose(motionProgress,order,total,{alreadyVisible:i<old,hidden:c==null});};
  const shownP=p.filter((c,i)=>pose('p',i,c).visible),shownD=d.filter((c,i)=>pose('d',i,c).visible);
  const dealerSlots=Array.from({length:Math.max(2,d.length+(v?.dealerHiddenCount||0))},(_,i)=>d[i]??null);
  return <><div className="cl-blackjack-hands"><section><h3>딜러 <span>{shownD.length?(active?'공개 ':'')+score(shownD):'—'}</span></h3><div className="cl-card-row">{dealerSlots.map((c,i)=><Card key={`${round?.id||'idle'}-d-${i}`} value={c} index={`dealer-${i}`} pose={pose('d',i,c)} hidden={c==null}/>)}</div></section><section><h3>내 카드 <span>{shownP.length?score(shownP):'—'}{p.length===2&&shownP.length===2&&score(p)===21?' · 블랙잭':''}</span></h3><div className="cl-card-row">{(p.length?p:[null,null]).map((c,i)=><Card key={`${round?.id||'idle'}-p-${i}`} value={c} index={`player-${i}`} pose={pose('p',i,c)} hidden={c==null}/>)}</div></section></div>{active?<div className="cl-bj-actions">{[['HIT','카드 받기'],['STAND','멈추기'],['DOUBLE','더블']].map(([a,label])=><button key={a} data-action={a} data-testid={`action-${a}`} disabled={busy||animating||!round.allowedActions.includes(a)||(a==='DOUBLE'&&balance<round.wagerTotal)} onClick={()=>onAction(a)}>{label}<small>{a}</small></button>)}{balance<round.wagerTotal&&<p>더블에 필요한 칩이 부족해요.</p>}</div>:<BetArea {...betProps} target="hand" label="내 베팅" odds="승리 1:1 · 블랙잭 3:2"/>}</>;
}
export function CasinoLobby({ snapshot, onChoose, onChooseExternal, disabled = false }) {
  return <><div className="cl-intro"><small>CHOOSE YOUR TABLE · 6 GAMES</small><h1>오늘의 테이블을 골라요.</h1></div><div className="cl-games cl-six-games">{Object.entries(LOBBY_GAMES).map(([id,g])=>{
    const blocked=disabled || (g.external ? !onChooseExternal : !snapshot);
    const select=()=>{if(!blocked)(g.external?onChooseExternal:onChoose)(id);};
    return <article className={`cl-game-card ${id}`} key={id} style={{'--accent':g.color}} role="button" tabIndex={blocked?-1:0} aria-disabled={blocked} aria-label={`${g.name} 플레이`} data-testid={`game-${id}`} onClick={select} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();if(!event.repeat)select();}}}><div className="cl-game-art" aria-hidden="true"><div className="oa-game-icon" style={{backgroundPosition:`${g.sprite * 100 / 3}% center`}}/><b>{g.en}</b>{g.external&&<span className="cl-card-table-mark">{id==='poker'?'♠':'21'}</span>}</div><div className="cl-game-copy"><small>{g.en}</small><h2>{g.name}</h2><p>{g.description}</p><span className="cl-game-currency">{g.currency}</span><small>{g.external&&!onChooseExternal?'카지노 건물 안에서 이용':`약 ${g.time} · 제한 시간 ${g.timeout||'없음'}`}</small></div></article>;
  })}</div></>;
}
function Dialog({ title, children, onClose }) { const ref=useRef(null); useEffect(()=>{const prev=document.activeElement; ref.current?.querySelector('button,input')?.focus();return()=>prev?.focus?.();},[]); return <div className="cl-dialog-shade" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}if(e.key==='Tab'){const items=[...ref.current.querySelectorAll('button,input')].filter(x=>!x.disabled),first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}><section ref={ref} role="dialog" aria-modal="true" aria-label={title} className="cl-dialog"><header><h2>{title}</h2><button onClick={onClose} aria-label="닫기">×</button></header>{children}</section></div>; }
function PresentationModal({ title, children, onClose, reduced }) {
  const ref = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.showModal();
    return () => { ref.current?.close(); previous?.focus?.(); };
  }, []);
  return <dialog ref={ref} className={`cl-presentation casino-lounge casino-enamel-ui${reduced?' reduced':''}`} aria-label={title} onCancel={event=>{event.preventDefault();onClose();}} onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();onClose();}}}>
    <header className="cl-presentation-heading"><h2>{title}</h2><button aria-label="닫기" onClick={onClose}>×</button></header>{children}
  </dialog>;
}
export default function CasinoLounge({ onClose = () => {}, onChooseExternal, startAtLobby = false }) {
  const [mode,setMode]=useState('server'),[snapshot,setSnapshot]=useState(null),[game,setGame]=useState(null),[draft,setDraft]=useState([]),[chip,setChip]=useState(100),[round,setRound]=useState(null),[phase,setPhase]=useState('IDLE'),[busy,setBusy]=useState(true),[error,setError]=useState(''),[dialog,setDialog]=useState(null),[progress,setProgress]=useState(1),[animationFrom,setAnimationFrom]=useState(null),[pending,setPending]=useState(null);
  const [settings,setSettings]=useState(()=>{try{return {sound:true,fast:false,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,...JSON.parse(localStorage.getItem('casino-lounge-settings')||'{}')};}catch{return {sound:true,fast:false,reduced:true};}});
  const practice=useRef(null),lock=useRef(false),timer=useRef(null),mounted=useRef(true),root=useRef(null),epoch=useRef(0),audio=useRef(null);
  const owner=useRef(null),pendingKey=useRef(null);
  async function service(){if(mode==='practice'){pendingKey.current=pendingStorageKey(mode);return practice.current ||= createPracticeService();}const actual=await casinoLoungeApi.identify();owner.current=requireSamePlayer(owner.current,actual);pendingKey.current=pendingStorageKey(mode,owner.current);return casinoLoungeApi.forPlayer(owner.current);}
  const sum=draft.reduce((a,b)=>a+b.amount,0),balance=snapshot?.wallet.balance??0,animating=phase==='PLAYING',result=phase==='SETTLED'&&round?.state==='SETTLED';
  const duration=settings.reduced?1:settings.fast?700:game==='roulette'?6000:game==='sicbo'?2800:2600;
  const playback=useRef({duration:2600});
  const savePending=(command)=>{setPending(command);if(command)localStorage.setItem(pendingKey.current,JSON.stringify(command));else localStorage.removeItem(pendingKey.current);};
  function beep(){if(!settings.sound)return;try{audio.current ||= new (window.AudioContext||window.webkitAudioContext)();const ctx=audio.current,o=ctx.createOscillator(),g=ctx.createGain();o.connect(g);g.connect(ctx.destination);o.frequency.value=550;g.gain.setValueAtTime(.035,ctx.currentTime);g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.12);o.start();o.stop(ctx.currentTime+.12);}catch{}}
  function accept(s,animate=false,method){setSnapshot(s);const r=loungeRoundAfterCommand(s,{method,startAtLobby});setAnimationFrom(animate&&r?.id===round?.id?round.visible:null);playback.current={duration};setRound(r);if(r){setGame(r.game);setDraft([]);if(animate){setPhase('PLAYING');setProgress(0);}else{setPhase(r.state==='PLAYING'?'PLAYER_ACTION':'SETTLED');setProgress(1);}}else{setGame(null);setPhase('IDLE');}}
  async function command(method,args=[],animate=false,retry=null){if(lock.current)return;lock.current=true;setBusy(true);setError('');if(method==='start')setPhase('LOCKED');const currentEpoch=epoch.current,c=retry||{method,args,key:newKey(),animate};if(method!=='enter')savePending(c);try{const api=await service();const s=await api[c.method](...c.args,c.key);if(!mounted.current||currentEpoch!==epoch.current)return;savePending(null);accept(s,c.animate,c.method);beep();return s;}catch(e){if(currentEpoch===epoch.current){setError(e.message||'서버에 연결할 수 없어요. 같은 요청으로 다시 확인해 주세요.');if(e.code==='SESSION_CHANGED'||e.status===401){setSnapshot(null);onClose();}else if(e.status>=400&&e.status<500){savePending(null);if(method==='start')setPhase('BETTING');}}}finally{lock.current=false;if(mounted.current)setBusy(false);}}
  useEffect(()=>{mounted.current=true;let cancelled=false;owner.current=null;pendingKey.current=null;setBusy(true);(async()=>{try{await service();if(cancelled)return;pendingKey.current=pendingStorageKey(mode,owner.current);const stored=loadOwnedPending(localStorage,mode,owner.current);if(stored){setPending(stored);await command(stored.method,stored.args,stored.animate,stored);}else await command('enter');}catch(e){if(!cancelled){setError(e.message);setBusy(false);}}})();return()=>{cancelled=true;mounted.current=false;cancelAnimationFrame(timer.current);};},[mode]);
  useEffect(()=>{localStorage.setItem('casino-lounge-settings',JSON.stringify(settings));},[settings]);
  useEffect(()=>{if(!animating)return;return playCasinoSound(({sicbo:'dice',roulette:'roulette',baccarat:'card',blackjack:'card'})[round?.game],settings.sound);},[animating,round?.id,round?.version,settings.sound]);
  useEffect(()=>{if(!animating)return;const start=performance.now(),length=playback.current.duration;const tick=()=>{const p=Math.min(1,(performance.now()-start)/length);setProgress(p);if(p>=1){setPhase(round?.state==='PLAYING'?'PLAYER_ACTION':'SETTLED');beep();}else timer.current=requestAnimationFrame(tick);};timer.current=requestAnimationFrame(tick);return()=>cancelAnimationFrame(timer.current);},[animating,round?.id,round?.version]);
  useEffect(()=>{if(settings.reduced&&animating){cancelAnimationFrame(timer.current);setProgress(1);setPhase(round?.state==='PLAYING'?'PLAYER_ACTION':'SETTLED');}},[settings.reduced,animating,round?.state]);
  useEffect(()=>{root.current?.querySelector('button:not(:disabled)')?.focus();},[game]);
  useEffect(()=>{const close=()=>exit();window.addEventListener('casino-lounge-close',close);return()=>window.removeEventListener('casino-lounge-close',close);});
  useEffect(()=>()=>{audio.current?.close();},[]);
  useEffect(()=>{
    let frame, previous=[];
    const poll=()=>{
      const pad=navigator.getGamepads?.()?.[0];
      if(pad){
        const down=pad.buttons.map(b=>b.pressed), rising=(i)=>down[i]&&!previous[i];
        const scope=root.current?.querySelector('dialog.cl-presentation[open],.cl-dialog')||root.current;
        const buttons=[...(scope?.querySelectorAll('button:not(:disabled),[role=button]:not([aria-disabled=true]),input')||[])].filter(b=>b.offsetParent!==null);
        const index=Math.max(0,buttons.indexOf(document.activeElement));
        if(rising(12)||rising(14))buttons[(index-1+buttons.length)%buttons.length]?.focus();
        if(rising(13)||rising(15))buttons[(index+1)%buttons.length]?.focus();
        if(rising(0))document.activeElement?.click?.();
        if(rising(1))scope?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
        previous=down;
      }
      frame=requestAnimationFrame(poll);
    };
    frame=requestAnimationFrame(poll);return()=>cancelAnimationFrame(frame);
  },[]);
  function choose(id){if(!snapshot||!canChooseLoungeGame({busy,pending,activeRound:snapshot?.activeRound}))return;setGame(id);setRound(null);setDraft([]);setError('');setPhase('BETTING');}
  async function chooseExternal(id){if(!onChooseExternal||!canChooseLoungeGame({busy,pending,activeRound:snapshot?.activeRound}))return;if(snapshot){const left=await command('leave');if(!left)return;}onChooseExternal(id);}
  function bet(target){if(busy||pending||phase!=='BETTING')return;if(sum+chip>balance){setError('보유 칩이 부족해요. 더 작은 칩을 선택하거나 연습 모드를 이용해 주세요.');return;}setDraft([...draft,{target,amount:chip}]);setError('');beep();}
  function repeat(){if(round.wagerTotal>balance){setError('같은 베팅을 불러오기에는 보유 칩이 부족해요.');return;}setDraft(round.bets.map(b=>({...b})));setRound(null);setPhase('BETTING');}
  async function exit(){if(lock.current)return;if(!snapshot&&!pending){onClose();return;}if(pending){setError('처리 중인 요청을 먼저 다시 확인해 주세요. 확정 베팅은 유지됩니다.');return;}const s=await command('leave');if(s)onClose();}
  function lobby(){if(snapshot?.activeRound||busy||pending)return;setGame(null);setRound(null);setDraft([]);setPhase('IDLE');}
  function switchMode(){if(busy||pending||snapshot?.activeRound)return;epoch.current++;setBusy(true);setSnapshot(null);setRound(null);setGame(null);setDraft([]);setPhase('IDLE');setMode(mode==='server'?'practice':'server');}
  const disabled=busy||!!pending||phase!=='BETTING'||sum+chip>balance,props={round,animating,motionProgress:animating?progress:1,animationFrom:animating?animationFrom:null,bets:round&&phase!=='BETTING'?round.bets:draft,onBet:bet,disabled};
  return createPortal(<section ref={root} data-testid="lounge-shell" className={`casino-lounge casino-enamel-ui ${game||'lobby'}${settings.reduced?' reduced':''}`} style={{'--accent':GAMES[game]?.color||'#dfbb79'}} role="dialog" aria-modal="true" aria-label="카지노 라운지" onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'&&!dialog){e.preventDefault();game&&!snapshot?.activeRound?lobby():exit();}if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)&&e.target.tagName!=='INPUT'){const buttons=[...root.current.querySelectorAll('button:not(:disabled),[role=button]:not([aria-disabled=true])')].filter(b=>b.offsetParent!==null),i=buttons.indexOf(document.activeElement);if(i>=0){e.preventDefault();buttons[(i+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)+buttons.length)%buttons.length]?.focus();}}}}>
    <div className="cl-modal-window">
    <header className="cl-top"><div className="cl-brand"><div><small>CRIMSON CASINO</small><strong>{game?GAMES[game].name:'카지노 라운지'}</strong></div></div><div className="cl-top-actions"><WalletDisplay balance={snapshot?.wallet.balance} practice={mode==='practice'}/>{snapshot&&game&&<div className="cl-header-game-controls"><button onClick={()=>setDialog('rules')}>규칙과 배당</button>{animating&&<button onClick={()=>{cancelAnimationFrame(timer.current);setProgress(1);setPhase(round.state==='PLAYING'?'PLAYER_ACTION':'SETTLED');}}>결과 빨리 보기</button>}</div>}<button onClick={()=>setDialog('settings')} aria-label="사운드 및 모션 설정">설정</button>{game&&<button onClick={lobby} disabled={busy||!!pending||!!snapshot?.activeRound} aria-label="카지노 로비로">←</button>}<button className="cl-close" onClick={exit} disabled={busy} aria-label="카지노 나가기">×</button></div></header>
    {error&&<div className="cl-error" role="alert">{error}{pending&&<button onClick={()=>command(pending.method,pending.args,pending.animate,pending)} disabled={busy}>같은 요청 다시 확인</button>}</div>}
    {!snapshot&&!busy&&<div className="cl-empty"><h2>라운지에 연결할 수 없어요</h2><p>로그인 후 카지노 안에서 입장하거나, 별도 연습 모드를 선택하세요.</p><button onClick={()=>command('enter')}>다시 연결</button><button onClick={switchMode}>연습 모드 시작</button><button onClick={onClose}>닫기</button></div>}
    {!snapshot&&busy&&<PresentationModal title="카지노 연결 중" reduced={settings.reduced} onClose={onClose}><p role="status">지갑과 경기 기록을 확인하고 있어요…</p></PresentationModal>}
    {!game&&(!busy||snapshot)&&<main className="cl-lobby-content"><CasinoLobby snapshot={snapshot} onChoose={choose} onChooseExternal={onChooseExternal?chooseExternal:undefined} disabled={!canChooseLoungeGame({busy,pending,activeRound:snapshot?.activeRound})}/></main>}
    {snapshot&&game&&<><main className="cl-table-layout"><div className="cl-table-main"><div className="cl-felt">{game==='sicbo'?<SicBoTable {...props}/>:game==='roulette'?<RouletteTable {...props}/>:game==='baccarat'?<BaccaratTable {...props}/>:<BlackjackTable {...props} busy={busy} balance={balance} onAction={action=>command('action',[round.id,{action,expectedVersion:round.version}],true)}/>}</div></div><aside><details className="cl-history-drawer" open><summary>최근 결과 보기</summary><RecentResults rounds={animating?(snapshot.history?.[game]||[]).filter(r=>r.id!==round?.id):snapshot.history?.[game]}/></details><p className="cl-aside-note">배당은 순이익 기준입니다.<br/>총 지급액에는 원금이 포함됩니다.</p></aside></main>{phase==='BETTING'&&<footer className="cl-controls"><ChipSelector selected={chip} onSelect={setChip} disabled={busy||!!pending}/><div className="cl-draft"><small>현재 베팅 합계</small><strong>{amount(sum)}</strong><small>사용 가능 {amount(balance-sum)}칩</small></div><div className="cl-control-actions"><button disabled={!draft.length||busy||!!pending} data-testid="bet-undo" onClick={()=>setDraft(draft.slice(0,-1))}>되돌리기</button><button disabled={!draft.length||busy||!!pending} data-testid="bet-clear" onClick={()=>setDraft([])}>전체 취소</button><button className="cl-start" data-testid="bet-start" disabled={!sum||busy||!!pending||sum>balance} onClick={()=>command('start',[{game,bets:validateBets(game,draft,balance)}],true)}>베팅 확정 · 시작</button></div>{balance>=100&&(sum+chip>balance)&&<p className="cl-insufficient">선택한 칩을 추가할 잔액이 부족해요. 더 작은 칩을 선택하거나 베팅을 되돌려 주세요.</p>}{balance<100&&<p className="cl-insufficient">최소 100칩이 필요해요. <button onClick={switchMode}>연습 모드</button><button onClick={exit}>나가기</button></p>}</footer>}</>}
    {(result||(animating&&(game==='sicbo'||game==='roulette')))&&<PresentationModal title={result?'이번 경기 결과':game==='sicbo'?'주사위 공개':'룰렛 회전'} reduced={settings.reduced} onClose={()=>{if(result)choose(game);else{cancelAnimationFrame(timer.current);setProgress(1);setPhase(round.state==='PLAYING'?'PLAYER_ACTION':'SETTLED');}}}>
      {result?<ResultPanel round={round} onRepeat={repeat} onNew={()=>choose(game)} onOther={lobby} onExit={exit}/>:<><div className="cl-reveal-art">{game==='sicbo'?<Dice3D dice={round.visible.dice} progress={progress} roundId={round.id}/>:<ObsidianWheel round={round} animating motionProgress={progress}/>}</div><p className="cl-reveal-caption">{game==='sicbo'?'세 주사위가 멈추면 결과를 공개해요.':'공이 멈추는 숫자를 확인하세요.'}</p></>}
    </PresentationModal>}
    {dialog&&<Dialog title={dialog==='rules'?`${GAMES[game].name} 규칙`:'사운드 및 모션 설정'} onClose={()=>setDialog(null)}>{dialog==='rules'?<><ul>{RULES[game].map(r=><li key={r}>{r}</li>)}</ul><p>100칩 단위로 보유 칩 안에서 베팅할 수 있어요. 베팅 확정 후에는 취소할 수 없어요.</p><p>베팅 100에 1:1 적중이면 원금을 포함해 200칩 지급합니다. 일부 영역이 적중해도 전체 순손익은 음수일 수 있어요.</p></>:<>{[['sound','효과음'],['fast','빠른 연출'],['reduced','모션 줄이기']].map(([key,label])=><label className="cl-setting" key={key}>{label}<input type="checkbox" checked={settings[key]} onChange={e=>setSettings({...settings,[key]:e.target.checked})}/></label>)}<p>연출 설정은 결과와 지급액에 영향을 주지 않아요.</p></>}</Dialog>}
    </div>
  </section>, document.body);
}

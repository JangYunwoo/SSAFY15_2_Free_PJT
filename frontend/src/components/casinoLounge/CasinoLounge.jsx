import CasinoExchangeButton from '../CasinoExchangeButton.jsx';
import SpecularButton from '../SpecularButton.jsx';
import { playCasinoSound } from '../../game/casinoSounds.js';
import '../../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { casinoLoungeApi } from '../../api/casinoLoungeApi.js';
import { newKey } from '../../api/v1.js';
import { pendingStorageKey, requireSamePlayer, loadOwnedPending } from './pending.js';
import { betUnit, removeBet, rouletteColor, validateBets } from '../../game/casinoLounge/rules.js';
import '../../styles/casino-lounge.css';
import '../../styles/casino-obsidian.css';
import './lounge-presentation.css';
import { ObsidianCard, ObsidianWheel } from './ObsidianArt.jsx';
import Dice3D from './Dice3D.jsx';
import { cardPose } from './motion.js';
import { canChooseLoungeGame, loungeRoundAfterCommand } from '../../game/casinoLoungeEntry.js';
import { i18n, useI18n } from '../../i18n.js';
import { casinoErrorText } from '../casinoSafety.js';

// 이름 · 설명 · 시간은 그릴 때마다 지금 언어로 만든다.
const game = (t, id, key, en, range, color, extra = {}) => ({ name: t(`casinoLounge${key}Name`), en, description: t(`casinoLounge${key}Desc`), time: t('casinoLoungeSeconds', { range }), color, ...extra });
const loungeGames = (t = i18n.t) => ({
  sicbo: game(t, 'sicbo', 'Sicbo', 'SIC BO', '10~20', '#e8ae56'),
  roulette: game(t, 'roulette', 'Roulette', 'ROULETTE', '15~25', '#d77789'),
  baccarat: game(t, 'baccarat', 'Baccarat', 'BACCARAT', '10~20', '#75b6e1'),
  blackjack: game(t, 'blackjack', 'Blackjack', 'BLACKJACK SOLO', '20~45', '#78c8a3'),
});
const lobbyGames = (t = i18n.t) => ({
  ...Object.fromEntries(Object.entries(loungeGames(t)).map(([id, info], sprite) => [id, { ...info, sprite, currency: t('casinoLoungeSoloChips') }])),
  poker: game(t, 'poker', 'Poker', 'TEXAS HOLD’EM', '60~180', '#deb578', { timeout: t('casinoSeconds', { count: 30 }), sprite: 2, external: true, currency: t('casinoLoungeMaxSix') }),
  marble: { name: t('casinoLoungeMarbleName'), en: 'DONGGLE MARBLE', description: t('casinoLoungeMarbleDesc'), time: t('casinoLoungeMinutes', { range: '4~8' }), timeout: t('casinoSeconds', { count: 10 }), color: '#8fce6b', art: '/assets/casino-obsidian/marble-seoul.webp', artFit: 'contain', external: true, mark: '16', currency: t('casinoLoungeMarblePlayers') },
});
const CHIPS = [10, 50, 100, 1000];
const ALL_CHIPS = [1, ...CHIPS];
function loadSelectedChip(storage) { try { const value = Number(storage?.getItem('casino-lounge-chip')); return ALL_CHIPS.includes(value) ? value : 1; } catch { return 1; } }
function saveSelectedChip(storage, value) { try { storage?.setItem('casino-lounge-chip', String(value)); } catch {} }
const amount = (n) => Number(n ?? 0).toLocaleString('ko-KR');
const signed = (n) => `${n > 0 ? '+' : ''}${amount(n)}`;
const RULE_COUNTS = { sicbo: ['Sicbo', 3], roulette: ['Roulette', 3], baccarat: ['Baccarat', 5], blackjack: ['Blackjack', 5] };
const rules = (t, id) => { const [key, count] = RULE_COUNTS[id]; return Array.from({ length: count }, (_, index) => t(`casinoLoungeRule${key}${index + 1}`)); };
function score(cards, baccarat = false) {
  let total = 0, aces = 0;
  for (const c of cards) { const r = c % 13; total += baccarat ? r === 12 ? 1 : r >= 8 ? 0 : r + 2 : r === 12 ? 11 : Math.min(r + 2, 10); if (r === 12) aces++; }
  if (baccarat) return total % 10;
  while (total > 21 && aces-- > 0) total -= 10;
  return total;
}
function summary(round) {
  const t = i18n.t;
  if (!round) return t('casinoLoungeNoHistory');
  const v = round.visible;
  if (round.game === 'sicbo') { const sum = v.dice.reduce((a, b) => a + b, 0), triple = new Set(v.dice).size === 1; return `${v.dice.join(' · ')} = ${sum} / ${triple ? t('casinoLoungeTriple') : `${sum < 11 ? t('casinoLoungeSmall') : t('casinoLoungeBig')} · ${sum % 2 ? t('casinoLoungeOdd') : t('casinoLoungeEven')}`}`; }
  if (round.game === 'roulette') return v.number === 0 ? `0 / ${t('casinoLoungeGreen')}` : `${v.number} / ${rouletteColor(v.number) === 'red' ? t('casinoLoungeRed') : t('casinoLoungeBlack')} / ${v.number % 2 ? t('casinoLoungeOdd') : t('casinoLoungeEven')}`;
  if (round.game === 'baccarat') { const p = score(v.playerCards, true), b = score(v.bankerCards, true); return `${p === b ? t('casinoLoungeTie') : p > b ? t('casinoLoungePlayerWins') : t('casinoLoungeBankerWins')} / ${p} : ${b}`; }
  return `${v.playerCards?.length === 2 && score(v.playerCards) === 21 ? t('casinoLoungeNatural') : score(v.playerCards) === 21 ? t('casinoLoungeRegular21') : ''}${round.net > 0 ? t('pokerWin') : round.net < 0 ? t('blackjackSeatLost') : t('casinoLoungePush')} / ${t('casinoLoungeScores', { me: score(v.playerCards), dealer: score(v.dealerCards) })}`;
}
export function WalletDisplay({ balance, trigger, disabled, open, reduced, hidden }) { const { t } = useI18n(); const displayed = hidden ? '—' : amount(balance); return <SpecularButton buttonRef={trigger} disabled={disabled} onClick={open} className="cl-wallet casino-quick-exchange-trigger" data-testid="lounge-wallet" aria-label={`${t('casinoFriendsExchangeAction')} · ${t('casinoChips')} ${displayed}`} radius={4} lineColor="#f0d28e" baseColor="#77643d" textColor="#ead8ad" tintOpacity={0} autoAnimate={!reduced} followMouse={!reduced}><img src="/assets/casino-chip-red-45deg.png" alt="" /><span><small>{t('casinoChips')}</small><strong>{displayed}</strong></span></SpecularButton>; }
export function ChipSelector({ selected, onSelect, disabled, chips = ALL_CHIPS }) { const { t } = useI18n(); return <div className="cl-chips" aria-label={t('casinoLoungeChipPicker')}>{chips.map(value => <button key={value} data-testid={`chip-${value}`} className={`cl-chip ${value === 1 ? 'chip-one' : `chip-${CHIPS.indexOf(value)}`}${selected === value ? ' selected' : ''}`} aria-pressed={selected === value} disabled={disabled} onClick={() => onSelect(value)}><span>{amount(value)}</span>{selected === value && <b aria-hidden="true">✓</b>}</button>)}</div>; }
export function RecentResults({ rounds }) { const { t } = useI18n(); return <section className="cl-history"><h3>{t('casinoLoungeRecent3')}</h3>{rounds?.length ? rounds.slice(0, 3).map((r, i) => <article key={r.id}><small>{t(['casinoLoungeLastRound', 'casinoLoungeTwoAgo', 'casinoLoungeThreeAgo'][i])}</small><p>{summary(r)}</p><strong className={r.net > 0 ? 'profit' : r.net < 0 ? 'loss' : ''}>{t('slotJackpotChips', { amount: signed(r.net) })}</strong></article>) : <p>{t('casinoLoungeFirstRound')}</p>}</section>; }
export function ResultPanel({ round, onRepeat, onNew, onOther, onExit }) { const { t } = useI18n(); return <section className="cl-result" data-testid="round-result" data-round-id={round.id} data-wager={round.wagerTotal} data-payout={round.payoutTotal} data-net={round.net} aria-live="polite"><small>{t('casinoLoungeThisResult')}</small><h2>{summary(round)}</h2><div className="cl-settlement"><div>{t('casinoLoungeBetTotal')}<strong>{amount(round.wagerTotal)}</strong></div><div>{t('casinoFriendsDealerFee')}<strong>{amount(round.dealerFee || 0)}</strong></div><div>{t('casinoLoungePaidTotal')}<strong>{amount(round.payoutTotal)}</strong></div><div>{round.net > 0 ? t('casinoLoungeNetGain') : round.net < 0 ? t('casinoLoungeNetLoss') : t('casinoLoungePush')}<strong className={round.net > 0 ? 'profit' : round.net < 0 ? 'loss' : ''}>{signed(round.net)}</strong></div><div>{t('casinoLoungeBalanceAfter')}<strong>{amount(round.balanceAfter)}</strong></div></div><div className="cl-result-footer"><details><summary>{t('casinoFriendsBeforeFee', { v0: t('casinoLoungeBySpot') })}</summary>{round.settlement?.map((s) => <p key={s.target}>{t('casinoLoungeSpotLine', { target: s.target, wager: amount(s.wager), payout: amount(s.payout), net: signed(s.net) })}</p>)}</details><div className="cl-result-actions"><button onClick={onRepeat}>{t('casinoLoungeRepeat')}</button><button data-testid="new-bet" onClick={onNew}>{t('casinoLoungeNewBet')}</button><button data-testid="other-game" onClick={onOther}>{t('casinoLoungeOtherGame')}</button><button onClick={onExit}>{t('casinoLoungeExit')}</button></div></div></section>; }
const Card = ObsidianCard;
function BetArea({ target, label, odds, bets, onBet, onRemoveBet, disabled, winning = false, color }) { const { t } = useI18n(); const total = bets.filter(b => b.target === target).reduce((a, b) => a + b.amount, 0); return <button className={`cl-bet${total ? ' has-bet' : ''}${winning ? ' hit' : ''} ${color || ''}`} data-target={target} data-testid={`bet-${target}`} disabled={disabled} onClick={() => onBet(target)} onContextMenu={event => { event.preventDefault(); if (!disabled) onRemoveBet(target); }}><span>{label}</span>{odds && <small>{odds}</small>}{total > 0 && <b className="cl-bet-stack">● {amount(total)}</b>}{winning && <em>{t('casinoLoungeHit')}</em>}</button>; }
export function SicBoTable({ round, animating, motionProgress=1, ...betProps }) { const { t } = useI18n(); const dice = round?.visible.dice || [1, 3, 5]; return <><div className={`cl-dome${animating ? ' shaking' : ''}`}><Dice3D dice={dice} progress={motionProgress} roundId={round?.id||'idle'}/><p>{animating ? t('casinoLoungeShaking') : round ? summary(round) : t('casinoLoungeSicboIdle')}</p></div><div className="cl-bet-grid sicbo">{[['small',t('casinoLoungeSmall'),'4~10 · 1:1'],['big',t('casinoLoungeBig'),'11~17 · 1:1'],['odd',t('casinoLoungeOdd'),t('casinoLoungeNoTriple')],['even',t('casinoLoungeEven'),t('casinoLoungeNoTriple')], ...[1,2,3,4,5,6].map(n=>[`number:${n}`,String(n),'1~3:1']),['triple',t('casinoLoungeAnyTriple'),'30:1']].map(([target,label,odds])=><BetArea key={target} {...betProps} target={target} label={label} odds={odds} winning={!animating && round?.settlement?.some(s=>s.target===target&&s.payout>0)} />)}</div></>; }
export function RouletteTable({ round, animating, motionProgress=1, ...betProps }) {
  const { t } = useI18n();
  return <div className="cl-roulette-layout"><div className="cl-wheel-wrap"><ObsidianWheel round={round} animating={animating} motionProgress={motionProgress}/><p>{animating ? t('casinoLoungeBallRolling') : round ? summary(round) : t('casinoLoungeRouletteIdle')}</p><div className="cl-zero-bet"><BetArea {...betProps} target="number:0" label="0" color="green" odds="35:1" winning={!animating&&round?.visible.number===0}/></div></div><div><div className="cl-number-panel" role="group" aria-label={t('casinoLoungeNumberPick')}><div className="cl-number-grid">{Array.from({length:36},(_,i)=>i+1).map(n=><BetArea {...betProps} key={n} target={`number:${n}`} label={String(n)} color={rouletteColor(n)} winning={!animating&&round?.visible.number===n}/>)}</div></div><div className="cl-bet-grid roulette">{[['red',t('casinoLoungeRed'),'1:1'],['black',t('casinoLoungeBlack'),'1:1'],['odd',t('casinoLoungeOdd'),'1:1'],['even',t('casinoLoungeEven'),'1:1'],['low','1~18','1:1'],['high','19~36','1:1'],['dozen:1','1~12','2:1'],['dozen:2','13~24','2:1'],['dozen:3','25~36','2:1']].map(([target,label,odds])=><BetArea {...betProps} key={target} target={target} label={label} odds={odds} winning={!animating&&round?.settlement?.some(s=>s.target===target&&s.payout>0)}/>)}</div></div></div>;
}
export function BaccaratTable({ round, animating, motionProgress=1, ...betProps }) {
  const { t } = useI18n();
  const v=round?.visible,p=v?.playerCards||[],b=v?.bankerCards||[],total=p.length+b.length||4;
  const pose=(order,c)=>cardPose(motionProgress,order,total,{hidden:c==null});
  const po=[0,2,4],bo=[1,3,p.length===3?5:4];
  const shownP=p.filter((c,i)=>pose(po[i],c).visible),shownB=b.filter((c,i)=>pose(bo[i],c).visible);
  return <><div className="cl-hands">{[[p,'PLAYER',t('casinoLoungePlayer'),po,shownP],[b,'BANKER',t('casinoLoungeBanker'),bo,shownB]].map(([cards,en,name,orders,shown])=><section key={en}><h3>{en} <small>{name}</small></h3><div className="cl-card-row">{(cards.length?cards:[null,null]).map((c,i)=><Card key={`${round?.id||'idle'}-${en}-${i}`} value={c} index={`${en}-${i}`} pose={pose(orders[i],c)} hidden={c==null}/>)}</div><strong>{shown.length?score(shown,true):'—'}</strong></section>)}</div>{animating&&motionProgress>.6&&(p.length===3||b.length===3)&&<p className="cl-stage-note">{t('casinoLoungeThirdCard')}</p>}<div className="cl-bet-grid baccarat">{[['player',t('casinoLoungePlayer'),'1:1'],['tie',t('casinoLoungeTie'),'8:1'],['banker',t('casinoLoungeBanker'),'0.95:1']].map(([target,label,odds])=><BetArea {...betProps} key={target} target={target} label={label} odds={odds} winning={!animating&&round?.settlement?.some(s=>s.target===target&&s.payout>0)}/>)}</div></>;
}
export function BlackjackTable({ round, animating, motionProgress=1, animationFrom, onAction, busy, balance, ...betProps }) {
  const { t } = useI18n();
  const v=round?.visible,p=v?.playerCards||[],d=v?.dealerCards||[],active=round?.state==='PLAYING';
  const previousP=animationFrom?.playerCards?.length||0,previousD=animationFrom?.dealerCards?.length||0;
  const newlyP=p.length-previousP,newlyD=d.length-previousD,total=Math.max(1,newlyP+newlyD);
  const pose=(hand,i,c)=>{const old=hand==='p'?previousP:previousD;const order=animationFrom?(hand==='p'?i-old:newlyP+i-old):(hand==='p'?i*2:i*2+1);return cardPose(motionProgress,order,total,{alreadyVisible:i<old,hidden:c==null});};
  const shownP=p.filter((c,i)=>pose('p',i,c).visible),shownD=d.filter((c,i)=>pose('d',i,c).visible);
  const dealerSlots=Array.from({length:Math.max(2,d.length+(v?.dealerHiddenCount||0))},(_,i)=>d[i]??null);
  return <><div className="cl-blackjack-hands"><section><h3>{t('blackjackDealer')} <span>{shownD.length?(active?t('casinoLoungeShown'):'')+score(shownD):'—'}</span></h3><div className="cl-card-row">{dealerSlots.map((c,i)=><Card key={`${round?.id||'idle'}-d-${i}`} value={c} index={`dealer-${i}`} pose={pose('d',i,c)} hidden={c==null}/>)}</div></section><section><h3>{t('casinoMyCards')} <span>{shownP.length?score(shownP):'—'}{p.length===2&&shownP.length===2&&score(p)===21?t('casinoLoungeBlackjackSuffix'):''}</span></h3><div className="cl-card-row">{(p.length?p:[null,null]).map((c,i)=><Card key={`${round?.id||'idle'}-p-${i}`} value={c} index={`player-${i}`} pose={pose('p',i,c)} hidden={c==null}/>)}</div></section></div>{active?<div className="cl-bj-actions">{[['HIT',t('casinoLoungeHitAction')],['STAND',t('casinoLoungeStandAction')],['DOUBLE',t('blackjackDouble')]].map(([a,label])=><button key={a} data-action={a} data-testid={`action-${a}`} disabled={busy||animating||!round.allowedActions.includes(a)||(a==='DOUBLE'&&balance<round.wagerTotal)} onClick={()=>onAction(a)}>{label}<small>{a}</small></button>)}{balance<round.wagerTotal&&<p>{t('casinoLoungeDoubleShort')}</p>}</div>:<BetArea {...betProps} target="hand" label={t('casinoLoungeMyBet')} odds={t('casinoLoungeBlackjackOdds')}/>}</>;
}
export function CasinoLobby({ snapshot, onChoose, onChooseExternal, disabled = false }) {
  const { t } = useI18n();
  return <><div className="cl-intro"><small>CHOOSE YOUR TABLE · 6 GAMES</small><h1>{t('casinoLoungeChooseTable')}</h1></div><div className="cl-games cl-six-games">{Object.entries(lobbyGames(t)).map(([id,g])=>{
    const blocked=disabled || (g.external ? !onChooseExternal : !snapshot);
    const select=()=>{if(!blocked)(g.external?onChooseExternal:onChoose)(id);};
    return <article className={`cl-game-card ${id}`} key={id} style={{'--accent':g.color}} role="button" tabIndex={blocked?-1:0} aria-disabled={blocked} aria-label={t('casinoLoungePlayAria', { name: g.name })} data-testid={`game-${id}`} onClick={select} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();if(!event.repeat)select();}}}><div className="cl-game-art" aria-hidden="true"><div className="oa-game-icon" style={g.art?{backgroundImage:`url(${g.art})`,backgroundSize:g.artFit||'cover',backgroundPosition:'center'}:{backgroundPosition:`${g.sprite * 100 / 3}% center`}}/><b>{g.en}</b>{g.external&&<span className="cl-card-table-mark">{g.mark||(id==='poker'?'♠':'21')}</span>}</div><div className="cl-game-copy"><small>{g.en}</small><h2>{g.name}</h2><p>{g.description}</p><span className="cl-game-currency">{g.currency}</span><small>{g.external&&!onChooseExternal?t('casinoLoungeInsideOnly'):t('casinoLoungeTiming', { time: g.time, limit: g.timeout||t('casinoLoungeNoLimit') })}</small></div></article>;
  })}</div></>;
}
function Dialog({ title, children, onClose }) { const { t } = useI18n(); const ref=useRef(null); useEffect(()=>{const prev=document.activeElement; ref.current?.querySelector('button,input')?.focus();return()=>prev?.focus?.();},[]); return <div className="cl-dialog-shade" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}if(e.key==='Tab'){const items=[...ref.current.querySelectorAll('button,input')].filter(x=>!x.disabled),first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}><section ref={ref} role="dialog" aria-modal="true" aria-label={title} className="cl-dialog"><header><h2>{title}</h2><button onClick={onClose} aria-label={t('close')}>×</button></header>{children}</section></div>; }
function PresentationModal({ title, children, onClose, reduced }) {
  const { t } = useI18n();
  const ref = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.showModal();
    return () => { ref.current?.close(); previous?.focus?.(); };
  }, []);
  return <dialog ref={ref} className={`cl-presentation casino-lounge casino-enamel-ui${reduced?' reduced':''}`} aria-label={title} onCancel={event=>{event.preventDefault();onClose();}} onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();onClose();}}}>
    <header className="cl-presentation-heading"><h2>{title}</h2><button aria-label={t('close')} onClick={onClose}>×</button></header>{children}
  </dialog>;
}
export default function CasinoLounge({ engine, onClose = () => {}, onChooseExternal, startAtLobby = false }) {
  const { t } = useI18n();
  const GAMES = loungeGames(t);
  const [snapshot,setSnapshot]=useState(null),[game,setGame]=useState(null),[draft,setDraft]=useState([]),[chip,setChip]=useState(()=>{try{return loadSelectedChip(globalThis.localStorage);}catch{return 1;}}),[round,setRound]=useState(null),[phase,setPhase]=useState('IDLE'),[busy,setBusy]=useState(true),[error,setError]=useState(''),[dialog,setDialog]=useState(null),[progress,setProgress]=useState(1),[animationFrom,setAnimationFrom]=useState(null),[pending,setPending]=useState(null);
  const [settings,setSettings]=useState(()=>{try{return {sound:true,fast:false,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,...JSON.parse(localStorage.getItem('casino-lounge-settings')||'{}')};}catch{return {sound:true,fast:false,reduced:true};}});
  const lock=useRef(false),timer=useRef(null),mounted=useRef(true),root=useRef(null),audio=useRef(null);
  const owner=useRef(null),pendingKey=useRef(null);
  async function service(){const actual=await casinoLoungeApi.identify();owner.current=requireSamePlayer(owner.current,actual);pendingKey.current=pendingStorageKey(owner.current);return casinoLoungeApi.forPlayer(owner.current);}
  const sum=draft.reduce((a,b)=>a+b.amount,0),balance=snapshot?.wallet.balance??0,animating=phase==='PLAYING',result=phase==='SETTLED'&&round?.state==='SETTLED';
  const duration=settings.reduced?1:settings.fast?700:game==='roulette'?6000:game==='sicbo'?2800:2600;
  const playback=useRef({duration:2600});
  const savePending=(command)=>{setPending(command);if(command)localStorage.setItem(pendingKey.current,JSON.stringify(command));else localStorage.removeItem(pendingKey.current);};
  function beep(){if(!settings.sound)return;try{audio.current ||= new (window.AudioContext||window.webkitAudioContext)();const ctx=audio.current,o=ctx.createOscillator(),g=ctx.createGain();o.connect(g);g.connect(ctx.destination);o.frequency.value=550;g.gain.setValueAtTime(.035,ctx.currentTime);g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.12);o.start();o.stop(ctx.currentTime+.12);}catch{}}
  function accept(s,animate=false,method){setSnapshot(s);const r=loungeRoundAfterCommand(s,{method,startAtLobby});setAnimationFrom(animate&&r?.id===round?.id?round.visible:null);playback.current={duration};setRound(r);if(r){setGame(r.game);setDraft([]);if(animate){setPhase('PLAYING');setProgress(0);}else{setPhase(r.state==='PLAYING'?'PLAYER_ACTION':'SETTLED');setProgress(1);}}else{setGame(null);setPhase('IDLE');}}
  async function command(method,args=[],animate=false,retry=null){if(lock.current)return;lock.current=true;setBusy(true);setError('');if(method==='start')setPhase('LOCKED');const c=retry||{method,args,key:newKey(),animate};if(method!=='enter')savePending(c);try{const api=await service();const s=await api[c.method](...c.args,c.key);if(!mounted.current)return;savePending(null);accept(s,c.animate,c.method);beep();return s;}catch(e){if(mounted.current){setError(casinoErrorText(e, t, 'casinoLoungeOffline'));if(e.code==='SESSION_CHANGED'||e.status===401){setSnapshot(null);onClose();}else if(e.status>=400&&e.status<500){savePending(null);if(method==='start')setPhase('BETTING');}}}finally{lock.current=false;if(mounted.current)setBusy(false);}}
  useEffect(()=>{mounted.current=true;let cancelled=false;owner.current=null;pendingKey.current=null;setBusy(true);(async()=>{try{await service();if(cancelled)return;pendingKey.current=pendingStorageKey(owner.current);const stored=loadOwnedPending(localStorage,owner.current);if(stored){setPending(stored);await command(stored.method,stored.args,stored.animate,stored);}else await command('enter');}catch(e){if(!cancelled){setError(casinoErrorText(e, t, 'casinoLoungeOffline'));setBusy(false);}}})();return()=>{cancelled=true;mounted.current=false;cancelAnimationFrame(timer.current);};},[]);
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
  function bet(target){if(busy||pending||phase!=='BETTING')return;if(sum+chip>balance){setError(t('casinoLoungeChipsShort'));return;}setDraft([...draft,{target,amount:chip}]);setError('');beep();}
  function unbet(target){if(busy||pending||phase!=='BETTING')return;setDraft(current=>removeBet(current,target,chip));setError('');}
  function repeat(){if(round.wagerTotal>balance){setError(t('casinoLoungeRepeatShort'));return;}setDraft(round.bets.map(b=>({...b})));setRound(null);setPhase('BETTING');}
  async function exit(){if(lock.current)return;if(!snapshot&&!pending){onClose();return;}if(pending){setError(t('casinoLoungePendingFirst'));return;}const s=await command('leave');if(s)onClose();}
  function lobby(){if(snapshot?.activeRound||busy||pending)return;setGame(null);setRound(null);setDraft([]);setPhase('IDLE');}
  const disabled=busy||!!pending||phase!=='BETTING',props={round,animating,motionProgress:animating?progress:1,animationFrom:animating?animationFrom:null,bets:round&&phase!=='BETTING'?round.bets:draft,onBet:bet,onRemoveBet:unbet,disabled};
  return createPortal(<section ref={root} data-testid="lounge-shell" className={`casino-lounge casino-enamel-ui ${game||'lobby'}${settings.reduced?' reduced':''}`} style={{'--accent':GAMES[game]?.color||'#dfbb79'}} role="dialog" aria-modal="true" aria-label={t('casinoLoungeTitle')} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'&&!dialog){e.preventDefault();game&&!snapshot?.activeRound?lobby():exit();}if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)&&e.target.tagName!=='INPUT'){const buttons=[...root.current.querySelectorAll('button:not(:disabled),[role=button]:not([aria-disabled=true])')].filter(b=>b.offsetParent!==null),i=buttons.indexOf(document.activeElement);if(i>=0){e.preventDefault();buttons[(i+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)+buttons.length)%buttons.length]?.focus();}}}}>
    <div className="cl-modal-window">
    <header className="cl-top"><div className="cl-brand"><div><small>CRIMSON CASINO</small><strong>{game?GAMES[game].name:t('casinoLoungeTitle')}</strong></div></div><div className="cl-top-actions"><CasinoExchangeButton engine={engine} disabled={busy || !!pending || animating} onExchanged={wallet => setSnapshot(current => current ? { ...current, wallet: { ...current.wallet, balance: wallet.chipBalance } } : current)} renderTrigger={props => <WalletDisplay balance={snapshot?.wallet.balance} reduced={settings.reduced} hidden={animating} {...props} />} />{snapshot&&game&&<div className="cl-header-game-controls"><button onClick={()=>setDialog('rules')}>{t('casinoLoungeRules')}</button>{animating&&<button onClick={()=>{cancelAnimationFrame(timer.current);setProgress(1);setPhase(round.state==='PLAYING'?'PLAYER_ACTION':'SETTLED');}}>{t('casinoLoungeSkip')}</button>}</div>}<button onClick={()=>setDialog('settings')} aria-label={t('casinoLoungeSettingsTitle')}>{t('casinoLoungeSettings')}</button>{game&&<button onClick={lobby} disabled={busy||!!pending||!!snapshot?.activeRound} aria-label={t('casinoLoungeToLobby')}>←</button>}<button className="cl-close" onClick={exit} disabled={busy} aria-label={t('casinoLoungeLeave')}>×</button></div></header>
    {error&&<div className="cl-error" role="alert">{error}{pending&&<button onClick={()=>command(pending.method,pending.args,pending.animate,pending)} disabled={busy}>{t('casinoLoungeRetrySame')}</button>}</div>}
    {!snapshot&&!busy&&<div className="cl-empty"><h2>{t('casinoLoungeCannotConnect')}</h2><p>{t('casinoLoungeLoginInside')}</p><button onClick={()=>command('enter')}>{t('casinoLoungeReconnect')}</button><button onClick={onClose}>{t('close')}</button></div>}
    {!snapshot&&busy&&<PresentationModal title={t('casinoLoungeConnecting')} reduced={settings.reduced} onClose={onClose}><p role="status">{t('casinoLoungeCheckingWallet')}</p></PresentationModal>}
    {!game&&(!busy||snapshot)&&<main className="cl-lobby-content"><CasinoLobby snapshot={snapshot} onChoose={choose} onChooseExternal={onChooseExternal?chooseExternal:undefined} disabled={!canChooseLoungeGame({busy,pending,activeRound:snapshot?.activeRound})}/></main>}
    {snapshot&&game&&<><main className="cl-table-layout"><div className="cl-table-main"><div className="cl-felt">{game==='sicbo'?<SicBoTable {...props}/>:game==='roulette'?<RouletteTable {...props}/>:game==='baccarat'?<BaccaratTable {...props}/>:<BlackjackTable {...props} busy={busy} balance={balance} onAction={action=>command('action',[round.id,{action,expectedVersion:round.version}],true)}/>}</div></div><aside><details className="cl-history-drawer" open><summary>{t('casinoLoungeShowRecent')}</summary><RecentResults rounds={animating?(snapshot.history?.[game]||[]).filter(r=>r.id!==round?.id):snapshot.history?.[game]}/></details><p className="cl-aside-note">{t('casinoLoungeOddsNote1')}<br/>{t('casinoLoungeOddsNote2')}</p></aside></main>{phase==='BETTING'&&<footer className="cl-controls"><ChipSelector selected={chip} onSelect={value=>{setChip(value);try{saveSelectedChip(globalThis.localStorage,value);}catch{}}} disabled={busy||!!pending}/><div className="cl-draft"><small>{t('casinoLoungeCurrentBet')}</small><strong>{amount(sum)}</strong><small>{t('casinoLoungeAvailable', { amount: amount(balance-sum) })}</small></div><div className="cl-control-actions"><button disabled={!draft.length||busy||!!pending} data-testid="bet-undo" onClick={()=>setDraft(draft.slice(0,-1))}>{t('casinoLoungeUndo')}</button><button disabled={!draft.length||busy||!!pending} data-testid="bet-clear" onClick={()=>setDraft([])}>{t('casinoLoungeClear')}</button><button className="cl-start" data-testid="bet-start" disabled={!sum||busy||!!pending||sum>balance} onClick={()=>command('start',[{game,bets:validateBets(game,draft,balance)}],true)}>{t('casinoLoungeConfirmStart')}</button></div>{balance>=betUnit(game)&&(sum+chip>balance)&&<p className="cl-insufficient">{t('casinoLoungeCannotAdd')}</p>}{balance<betUnit(game)&&<p className="cl-insufficient">{t('casinoLoungeMinChips', { unit: betUnit(game) })} <button onClick={exit}>{t('casinoLoungeExit')}</button></p>}</footer>}</>}
    {(result||(animating&&(game==='sicbo'||game==='roulette')))&&<PresentationModal title={result?t('casinoLoungeThisResult'):game==='sicbo'?t('casinoLoungeDiceReveal'):t('casinoLoungeWheelSpin')} reduced={settings.reduced} onClose={()=>{if(result)choose(game);else{cancelAnimationFrame(timer.current);setProgress(1);setPhase(round.state==='PLAYING'?'PLAYER_ACTION':'SETTLED');}}}>
      {result?<ResultPanel round={round} onRepeat={repeat} onNew={()=>choose(game)} onOther={lobby} onExit={exit}/>:<><div className="cl-reveal-art">{game==='sicbo'?<Dice3D dice={round.visible.dice} progress={progress} roundId={round.id}/>:<ObsidianWheel round={round} animating motionProgress={progress}/>}</div><p className="cl-reveal-caption">{game==='sicbo'?t('casinoLoungeDiceCaption'):t('casinoLoungeWheelCaption')}</p></>}
    </PresentationModal>}
    {dialog&&<Dialog title={dialog==='rules'?t('casinoLoungeRulesTitle', { name: GAMES[game].name }):t('casinoLoungeSettingsTitle')} onClose={()=>setDialog(null)}>{dialog==='rules'?<><ul>{rules(t, game).map(r=><li key={r}>{r}</li>)}</ul><p>{t('casinoLoungeRuleChips', { unit: betUnit(game) })}</p><p>{t('casinoLoungeRulePayout')}</p></>:<>{[['sound',t('casinoLoungeSound')],['fast',t('casinoLoungeFast')],['reduced',t('casinoLoungeReduced')]].map(([key,label])=><label className="cl-setting" key={key}>{label}<input type="checkbox" checked={settings[key]} onChange={e=>setSettings({...settings,[key]:e.target.checked})}/></label>)}<p>{t('casinoLoungeSettingsNote')}</p></>}</Dialog>}
    </div>
  </section>, document.body);
}

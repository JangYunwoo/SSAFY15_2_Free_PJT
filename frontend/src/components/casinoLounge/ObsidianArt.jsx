import { useId } from 'react';
import { WHEEL_ORDER, rouletteColor } from '../../game/casinoLounge/rules.js';
import { cardPips } from './visualLayout.js';
import { wheelPose } from './motion.js';
import { useI18n } from '../../i18n.js';

const ranks = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const names = ['casinoSuitClub','casinoSuitDiamond','casinoSuitHeart','casinoSuitSpade'];
const asset = `${import.meta.env.BASE_URL}assets/casino-obsidian/`;
export function Suit({ suit, ...props }) {
  const paths = ['M50 12C29-2 10 26 30 40C2 32-4 66 19 72C31 77 40 70 45 63L38 88H62L55 63C62 74 76 78 88 69C108 50 83 30 69 40C87 19 68-3 50 12Z','M50 3L88 50L50 97L12 50Z','M50 90C39 76 2 53 2 28C2-2 39-7 50 17C61-7 98-2 98 28C98 53 61 76 50 90Z','M50 2C34 22 3 42 3 63C3 91 37 91 45 70L38 96H62L55 70C63 91 97 91 97 63C97 42 66 22 50 2Z'];
  return <svg viewBox="0 0 100 100" aria-hidden="true" {...props}><path fill="currentColor" d={paths[suit]}/></svg>;
}
function Court({ rank }) {
  return <div className="oa-court" aria-hidden="true" style={{backgroundPosition:`${['J','Q','K'].indexOf(rank)*50}% center`}}/>;
}
export function ObsidianCard({ value, hidden, pose={deal:1,flip:hidden?0:1}, index=0, simple=false }) {
  const { t } = useI18n();
  const rank=ranks[value%13], suit=Math.floor(value/13), court=['J','Q','K'].includes(rank), visible=value!=null&&pose.flip>=.5;
  return <div className="oa-card-deal" data-simple={simple || undefined} data-card-slot={index} data-hidden={!visible} data-flip={pose.flip.toFixed(3)} style={{transform:`translate3d(${(1-pose.deal)*75}px,${(1-pose.deal)*-65-Math.sin(pose.flip*Math.PI)*9}px,0) rotate(${(1-pose.deal)*18}deg)`,opacity:.25+.75*pose.deal}} aria-label={visible?`${rank} ${t(names[suit])}`:t('casinoHiddenCard')}>
    <div className="oa-card-turn" style={{transform:`rotateY(${(1-pose.flip)*180}deg)`}}>
      <div className={`cl-card oa-card oa-card-front${suit===1||suit===2?' red':''}`} aria-hidden="true">{value!=null&&<><div className="oa-index"><b>{rank}</b><Suit suit={suit}/></div><div className="oa-card-center">{simple?<Suit suit={suit}/>:court?<Court rank={rank}/>:cardPips(value%13).map(([x,y],i)=><Suit key={i} suit={suit} style={{left:`${x}%`,top:`${y}%`}}/>)}</div><div className="oa-index lower"><b>{rank}</b><Suit suit={suit}/></div></>}</div>
      <div className="cl-card oa-card oa-card-reverse" aria-hidden="true"><img src={`${asset}card-back.png`} alt=""/></div>
    </div>
  </div>;
}
export function ObsidianWheel({ round, animating, motionProgress=1 }) {
  const { t } = useI18n();
  const id=useId().replaceAll(':',''),number=round?.visible.number??0;
  const {wheelAngle,ballAngle,radius,height}=wheelPose(number,round?motionProgress:1,round?.id||'idle');
  const point=(r,a)=>`${r*Math.cos(a*Math.PI/180)},${r*Math.sin(a*Math.PI/180)}`;
  return <svg className="cl-wheel oa-wheel" viewBox="-205 -205 410 410" role="img" data-motion="roulette" data-progress={motionProgress.toFixed(3)} data-wheel-angle={wheelAngle} data-ball-angle={ballAngle} data-ball-radius={radius} data-number={number} aria-label={animating?t('rouletteFloorSpinning'):t('casinoLoungeWheelAria', { number })}><defs><radialGradient id={`${id}gold`}><stop stopColor="#fff0be"/><stop offset=".35" stopColor="#b38a4b"/><stop offset=".55" stopColor="#f3d08b"/><stop offset=".8" stopColor="#66441f"/><stop offset="1" stopColor="#d1aa67"/></radialGradient><radialGradient id={`${id}ball`} cx="30%" cy="25%"><stop stopColor="#fff"/><stop offset=".5" stopColor="#f8eacc"/><stop offset="1" stopColor="#9e8a64"/></radialGradient><clipPath id={`${id}rotor`}><circle r="106"/></clipPath></defs><image href={`${asset}wheel-body.png`} x="-205" y="-205" width="410" height="410"/>
    <g transform={`rotate(${wheelAngle})`}>{WHEEL_ORDER.map((n,i)=>{const a=(i-.5)*360/37-90,b=(i+.5)*360/37-90;return <g key={n} data-pocket={n}><path d={`M${point(108,a)}L${point(136,a)}A136 136 0 0 1 ${point(136,b)}L${point(108,b)}A108 108 0 0 0 ${point(108,a)}`} fill={n===0?'#1b513d':rouletteColor(n)==='red'?'#722532':'#141718'} stroke="#b99a60" strokeWidth=".8"/><path d={`M${point(109,a)}L${point(125,a)}`} stroke="#ead099" strokeWidth="1.5"/><text x={128*Math.cos(i*2*Math.PI/37-Math.PI/2)} y={128*Math.sin(i*2*Math.PI/37-Math.PI/2)} textAnchor="middle" dominantBaseline="central" fill="#fff5dc" fontSize="9" fontFamily="Georgia,serif">{n}</text></g>;})}<image href={`${asset}wheel-body.png`} x="-205" y="-205" width="410" height="410" clipPath={`url(#${id}rotor)`}/></g><g transform={`rotate(${ballAngle})`}><ellipse cx={radius+2} cy="3" rx={7+height*.3} ry="5" fill="#0008" opacity={.7-height*.035}/><circle cx={radius} cy={-height} r="6" fill={`url(#${id}ball)`}/></g></svg>;
}

import {BATTLE_RULES as RULES} from './battleModel.js';
import {threatDirection} from './survivalView.js';
export function battleCrosshairBloom(category,burst=1,age=Infinity,mods={}){
 const c=RULES.categories[category];if(!c)return 0;
 const sustained=category==='rifle'&&age<(c.burstReset||0)?Math.min(c.burstSpreadMax,1+Math.max(0,burst-1)*c.burstSpreadGrowth):1;
 return Math.min(18,c.spread*100*(1-.1*(mods.stable||0))+(sustained-1)*5);
}
export const weaponHandlingHint=category=>({pistol:'안정적인 단발 · 빠른 자세 복귀',rifle:'짧게 점사 · 연사하면 퍼짐 증가',shotgun:'근거리 위력 · 발사 뒤 펌프 동작'}[category]||'');
export function nextBattleZoneAdvice(room,eye,yaw){
 const next=room.nextZone;if(!next||!eye.alive||next.in>30)return '';
 const distance=Math.hypot(eye.x-next.x,eye.z-next.z)-next.radius;if(distance<=0)return '';
 return `다음 원 ${threatDirection({x:next.x,z:next.z},eye,yaw).label} ${Math.ceil(distance+2)}m · ${next.in>0?Math.ceil(next.in)+'초 후 수축':'수축 중'}`;
}

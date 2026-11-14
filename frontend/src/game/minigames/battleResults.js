import {battleCategory} from './battleModel.js';
const teamName=team=>Number(team)===1?'블루팀':Number(team)===2?'레드팀':`${team}팀`;
export function battleWinnerPresentation(room){
 const winners=(room?.players||[]).filter(player=>player.placement===1);
 if(room?.phase!=='finished'||!winners.length||battleAdminEnded(room))return null;
 if(room.gameMode==='team'){
  const teams=[...new Set(winners.map(player=>player.team).filter(Boolean))],names=winners.map(player=>player.name).filter(Boolean);
  return {title:teams.length===1?`${teamName(teams[0])} 우승`:`공동 우승 · ${teams.map(teamName).join(', ')}`,names};
 }
 const names=winners.map(player=>player.name).filter(Boolean);
 return {title:names.length===1?`${names[0]} 우승`:`공동 우승 · ${names.join(', ')}`,names};
}
/** 운영자가 강제 종료한 판 (5번 추가할 일 A-3): 서버가 aborted · endReason=admin 을 보낸다 */
export const BATTLE_ADMIN_END_TEXT='운영자가 경기를 종료했어요 · 이번 경기는 기록 · 경험치가 없어요';
export function battleAdminEnded(room){return !!room&&room.aborted===true&&room.endReason==='admin';}
export function battleRoundPresentation(room,me){
 const finished=room.phase==='finished',survivors=room.players.filter(p=>p.alive).length;
 if(battleAdminEnded(room))return {finished:true,canSpectate:false,standing:'중단',outcome:'운영자 종료 · 경기 중단',status:BATTLE_ADMIN_END_TEXT};
 return {finished,canSpectate:!finished&&room.phase==='playing'&&!me.alive&&survivors>0,
  standing:me.alive?(survivors>1?'공동 1위':'1위'):me.placement+'위',
  outcome:me.alive?(survivors>1?'제한 시간 종료 · 공동 1위':'최후 생존 · 경기 종료'):'탈락 · '+me.placement+'위',
  status:finished?(room.practice?'친구와 연습 종료 · 대전 기록과 보상에 반영하지 않아요':room.resultSaved?'경기 기록 저장 완료':'경기 기록 저장 중…'):'남은 참가자를 관전할 수 있어요.'};
}
export function resultLoadout(telemetry){return (telemetry?.loadout||[]).filter(g=>['pistol','rifle','shotgun'].includes(g.category)).slice(0,2);}
export function nextBattleTip(t){if(t?.cause==='zone')return '다음 판에는 수축 전에 지도 원을 확인하고 가까운 엄폐물을 따라 이동해 보세요.';if(t?.drySeconds>10)return '다음 판에는 예비 탄약을 먼저 챙기고 두 번째 총도 확보해 보세요.';if(t?.shotsFired>5&&t?.shotsHit/t.shotsFired<.2)return '사격장에서 짧게 점사하며 조준점을 표적에 유지해 보세요.';return '이번 판과 다른 카테고리나 그림으로 다시 도전해 보세요.';}
export function gunArtCanvas(art,category){const canvas=document.createElement('canvas');canvas.width=64;canvas.height=40;canvas.className='battle-result-art';canvas.setAttribute('role','img');canvas.setAttribute('aria-label',`이번 판 ${battleCategory(category).name} 그림`);if(Array.isArray(art?.pixels)&&art.pixels.length===10240){const ctx=canvas.getContext('2d'),data=ctx.createImageData(64,40);data.data.set(art.pixels);ctx.putImageData(data,0,0);}return canvas;}
export function appendBattleResultArt(panel,telemetry,artFor){
 const guns=resultLoadout(telemetry);if(!guns.length)return;
 const section=document.createElement('section');section.className='battle-result-guns';const title=document.createElement('h3');title.textContent='이번 판, 내 총';section.append(title);
 for(const gun of guns){const card=document.createElement('figure'),caption=document.createElement('figcaption');caption.textContent=battleCategory(gun.category).name;card.append(gunArtCanvas(artFor(gun.category),gun.category),caption);section.append(card);}
 const stats=document.createElement('p');stats.textContent=(telemetry.categories||[]).map(c=>`${battleCategory(c.category).name} · 발사 ${c.shots} / 피해 ${Math.round(c.damage)} / 처치 ${c.kills}`).join('  ·  ');section.append(stats);
 panel.append(section);
}

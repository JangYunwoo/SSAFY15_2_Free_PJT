const number=(v,max=10000)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,Math.min(max,v)):null;
export function exportBattleStudy(rows,{participant='',ruleVersion}={}){
 const validParticipant=/^P0[1-8]$/.test(participant)?participant:'';
 const runs=rows.filter(r=>r.ruleVersion===ruleVersion).slice(0,30).map((r,i)=>({run:i+1,practice:r.practice===true,difficulty:['easy','normal','hard'].includes(r.difficulty)?r.difficulty:'normal',status:['finished','eliminated','left'].includes(r.status)?r.status:'left',cause:['combat','zone','survived','leave'].includes(r.cause)?r.cause:'unknown',firstWeaponAt:number(r.firstWeaponAt,480),firstCombatAt:number(r.firstCombatAt,480),drySeconds:number(r.drySeconds,480),survived:number(r.at,480),shotsFired:number(r.shotsFired),shotsHit:number(r.shotsHit),damage:number(r.damage),placement:number(r.placement,8),rematchStarted:!!r.rematchedTo,performance:r.performance?{samples:number(r.performance.samples,1200),medianMs:number(r.performance.medianMs,2000),p95Ms:number(r.performance.p95Ms,2000),fps:number(r.performance.fps,1000),graphics:['low','balanced','high'].includes(r.performance.graphics)?r.performance.graphics:'high'}:null}));
 return {format:'drawn-gun-study-v1',participant:validParticipant,ruleVersion,runs};
}
export function parseBattleStudy(value){
 if(value?.format!=='drawn-gun-study-v1'||!/^P0[1-8]$/.test(value.participant)||typeof value.ruleVersion!=='string'||value.ruleVersion.length>80||!Array.isArray(value.runs)||value.runs.length>30)throw Error('P01~P08 참가 코드와 올바른 내보내기 파일이 필요해요.');
 const clean=exportBattleStudy(value.runs.map(r=>({...r,id:'local',ruleVersion:value.ruleVersion,at:r.survived,rematchedTo:r.rematchStarted?'yes':null})),{participant:value.participant,ruleVersion:value.ruleVersion});return clean;
}
export function summarizeBattleStudy(files,{ruleVersion,practice=false}={}){
 const participants=new Map();for(const f of files){const clean=parseBattleStudy(f);if(ruleVersion&&clean.ruleVersion!==ruleVersion)continue;participants.set(clean.participant,clean);}
 const rows=[...participants.values()].flatMap(f=>f.runs.filter(r=>r.practice===practice&&r.status!=='left').slice(0,3).map(r=>({...r,participant:f.participant}))),avg=key=>{const v=rows.map(r=>r[key]).filter(Number.isFinite);return v.length?v.reduce((a,b)=>a+b,0)/v.length:null;};
 return {participants:[...participants.values()].filter(f=>f.runs.some(r=>r.practice===practice&&r.status!=='left')).length,runs:rows.length,firstWeapon:avg('firstWeaponAt'),firstCombat:avg('firstCombatAt'),drySeconds:avg('drySeconds'),rematches:rows.filter(r=>r.rematchStarted).length,combatDeaths:rows.filter(r=>r.cause==='combat').length,zoneDeaths:rows.filter(r=>r.cause==='zone').length,rows};
}
export function downloadBattleJson(value,filename){const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

export const BATTLE_TRAINING_OPTIONS_KEY='seoul-island-battle-training-options-v1';
export const normalizeBattleTrainingOptions=value=>({infiniteAmmo:value?.infiniteAmmo===true});
export function loadBattleTrainingOptions(storage){
 try{return normalizeBattleTrainingOptions(JSON.parse((storage||globalThis.localStorage)?.getItem(BATTLE_TRAINING_OPTIONS_KEY)));}catch{return normalizeBattleTrainingOptions();}
}
export function saveBattleTrainingOptions(storage,value){
 try{(storage||globalThis.localStorage).setItem(BATTLE_TRAINING_OPTIONS_KEY,JSON.stringify(normalizeBattleTrainingOptions(value)));return true;}catch{return false;}
}
export const canConfigureBattleTraining=training=>!!training?.room&&training.room.id==='training'&&!training.isTutorial&&!training.isAimCoach&&!training.mobility;
export const battleTrainingInfiniteAmmo=training=>canConfigureBattleTraining(training)&&training.infiniteAmmo===true;
export function setBattleTrainingInfiniteAmmo(training,enabled){
 if(!canConfigureBattleTraining(training))return false;
 training.infiniteAmmo=enabled===true;return true;
}

let sectionSerial=0;
/** Local shooting-range preferences. This never changes network controls or match rules. */
export function createBattleTrainingSettings(game,{onChange=()=>{},storage}={}){
 const training=game.training;if(!canConfigureBattleTraining(training))return null;
 const section=document.createElement('fieldset');section.className='battle-training-settings';section.setAttribute('aria-label','사격 연습 설정');
 const legend=document.createElement('legend');legend.textContent='사격 연습';
 const label=document.createElement('label');label.className='battle-setting-check';
 const input=document.createElement('input');input.type='checkbox';input.checked=battleTrainingInfiniteAmmo(training);input.setAttribute('aria-label','무한 예비 탄약');
 const help=document.createElement('p');help.id='battle-training-ammo-help-'+(++sectionSerial);help.className='battle-training-setting-help';help.textContent='탄창이 비면 장전해야 해요. 탄창 크기와 장전 시간은 그대로이며 연습 경기·대전에는 적용되지 않아요.';input.setAttribute('aria-describedby',help.id);
 const status=document.createElement('p');status.className='battle-training-setting-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 input.onchange=()=>{
  if(game.training!==training||!setBattleTrainingInfiniteAmmo(training,input.checked)){input.checked=false;status.textContent='일반 사격 연습에서만 바꿀 수 있어요.';return;}
  const saved=saveBattleTrainingOptions(storage,{infiniteAmmo:input.checked});
  status.textContent=(input.checked?'무한 예비 탄약을 켰어요. 장전은 필요해요.':'유한 탄약으로 바꿨어요. 현재 탄창은 그대로예요.')+(saved?'':' 이 연습에는 적용됐지만 브라우저에는 저장하지 못했어요.');
  onChange(training);
 };
 label.append(input,document.createTextNode('무한 예비 탄약'));section.append(legend,label,help,status);return section;
}

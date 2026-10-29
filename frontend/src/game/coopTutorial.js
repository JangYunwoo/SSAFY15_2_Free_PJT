export const CONSTRUCTION_TUTORIAL_KEY='coop.tutorial.v1';

// 서버가 확인한 내 행동을 기준으로 안내한다. 팀이 다음 단계로 넘어가면 현재 작업을 먼저 설명한다.
export function constructionLesson(c){
  if(!c||!c.skillGame)return null;
  if(c.status==='WAITING'||c.status==='READY')return {id:'ready',step:0,title:c.shiftMinutes?'한 건물을 끝까지 지어요':'함께 서울아레나를 지어요',text:c.shiftMinutes?'1분은 4단계, 3분은 6단계, 5분은 8단계예요. 긴 근무일수록 한 건물의 시공량이 늘어나요. 끝까지 일하면 장기 추가금도 받아요.':'일반 시공 → 지붕 설치, 두 단계면 완공! 준비 버튼을 누르면 시작해요.',hint:'혼자 시작해도 괜찮아요.'};
  if(c.status==='FINISHED')return {id:'done',step:4,title:c.outcome==='SHIFT_COMPLETE'?'근무 완료!':c.outcome==='SUCCESS'?'첫 공사 완료!':'다시 도전해 볼까요?',text:c.shiftMinutes?'완료한 작업을 기준으로 급여가 정산됐어요. 다음 근무도 도전해 보세요.':'노란 화살표를 따라 운반하고, 초록 타이밍을 노려 보세요.',hint:'게임 방법은 언제든 다시 열 수 있어요.'};
  if(c.status!=='PLAYING')return null;
  if(c.phase==='CELEBRATE')return {id:'complete',step:4,title:'서울아레나 한 동 완공!',text:'완공한 건물은 근무가 끝날 때까지 유지돼요. 새 건물을 다시 짓지 않아요.',hint:'6초 감상 후 자유롭게 둘러보세요. 선택한 근무 시간이 끝나면 정산해요.'};
  if(c.phase==='ROOF')return {id:'roof',step:4,title:'마지막! 지붕을 올려요',text:'앞쪽 작업 지점에서 E를 계속 누르세요. 함께 작업하면 더 빨라요.',hint:c.boostCharges>0?'E를 누른 채 Space / 크레인 지원 버튼!':'조립에서 퍼펙트를 맞히면 지붕 작업에 쓸 크레인 지원이 쌓여요.'};
  const me=c.me||{};
  if(c.timingSlot)return {id:'timing',step:3,title:'초록에서 한 번 더!',text:'움직이는 막대가 초록 구간에 오면 E / Space 또는 타이밍 버튼을 누르세요.',hint:'초록 PERFECT · 노랑 GOOD · 미스해도 자재는 그대로예요.'};
  if(me.assembled>0)return {id:'repeat',step:3,title:c.buildStage?`${c.buildStage.index+1}/${c.buildStage.count} · ${c.buildStage.name}`:'좋아요! 다음 작업 지점으로',text:c.buildStage?`이번 공정 ${Math.max(0,c.buildStage.total-c.buildStage.completed)}회 남았어요. 새 작업 지점으로 자재를 운반하고 조립하세요.`:`일반 시공 ${Math.max(0,c.goal-1-c.assembled)}회 남았어요. 노란 화살표를 따라 다시 자재를 운반하고 조립하세요.`,hint:'완료한 공사는 유지되고, 다음 공정으로 이어져요.'};
  if(!(me.picked>0||me.carry>0||me.delivered>0||me.assembled>0))return {id:'pick',step:1,title:'자재를 주워요',text:'WASD / 방향키로 노란 화살표를 따라가세요. 자재 옆에서 E 또는 화면의 E 버튼!',hint:'한 번에 최대 3개까지 들 수 있어요.'};
  if(!(me.delivered>0||me.assembled>0))return {id:'deliver',step:2,title:'작업 지점으로 운반해요',text:'노란 작업 표시까지 가져가 E로 내려놓으세요. 자재 2개가 모이면 조립할 수 있어요.',hint:'자재가 부족하면 같은 방법으로 한 번 더 가져와요.'};
  return {id:'assemble',step:3,title:'타이밍 조립을 시작해요',text:'자재가 모인 작업 지점에서 E를 누르세요. 초록 구간에서 E / Space를 한 번 더!',hint:'퍼펙트 성공 → 마지막에 쓸 크레인 지원 +1'};
}

export function constructionAward(c){
  if(!['SUCCESS','SHIFT_COMPLETE'].includes(c?.outcome))return null;
  if(c.outcome==='SHIFT_COMPLETE'&&!(c.players||[]).some(p=>p.completedUnits>0))return null;
  const total=(c.players||[]).reduce((sum,p)=>({perfect:sum.perfect+(p.perfect||0),good:sum.good+(p.good||0),misses:sum.misses+(p.misses||0)}),{perfect:0,good:0,misses:0});
  const attempts=total.perfect+total.good+total.misses;
  const accuracy=attempts?(total.perfect+total.good)/attempts:0;
  const stars=attempts&&total.misses===0&&total.perfect/attempts>=.8?3:accuracy>=.6?2:1;
  return {stars,title:stars===3?'금빛 시공팀':stars===2?'든든한 시공팀':'완공한 시공팀',...total};
}

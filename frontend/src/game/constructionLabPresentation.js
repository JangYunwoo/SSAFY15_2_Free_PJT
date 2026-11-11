import { LAB_STAGES, LAB_SUPPLIES, labAtWork, labCapacity, labPad, labStage, labTarget, labTotalJobs } from './constructionLabRules.js';

export const LAB_TOTAL_JOBS = LAB_STAGES.reduce((sum, stage) => sum + stage.jobs, 0);

// 화면과 길 안내가 같은 다음 행동을 사용한다. 자재가 없으면 설치 구역 대신 적치장을 안내한다.
export function labTaskView(state) {
  const stage = labStage(state), supply = LAB_SUPPLIES.find(item => item.kind === stage.material);
  const pad = labPad(state), nearPad = Math.hypot(state.player.x - pad.x, state.player.z - pad.z) < 1.9;
  const nearSupply = Math.hypot(state.player.x - supply.x, state.player.z - supply.z) < 1.9;
  const ready = state.stock >= stage.cost || !!state.crane?.loaded;
  let step = 'collect', title = `${supply.name} 모으기`, detail = `적치장에서 E · 필요한 자재 ${stage.cost}개`, target = supply;
  let action = `${supply.name} 줍기 · E`, enabled = nearSupply && state.carry.length < labCapacity(state);
  if (state.carry.length && !ready) {
    step = 'deliver'; title = '노란 작업 구역으로 운반'; detail = `E로 납품 · ${state.stock}/${stage.cost}개 준비`; target = pad;
    action = '자재 내려놓기 · E'; enabled = nearPad;
  } else if (ready || state.manual || state.operating || state.drop) {
    step = 'install'; target = pad;
    title = stage.method === 'crane' ? '건물 위 초록 착지면에 설치' : stage.method === 'bolt' ? '유리 볼트 네 곳 고정' : '건물 기초판 다지기';
    detail = stage.method === 'crane' ? 'R로 올리기 → 방향키로 운반 → F로 내리기 → 멈춘 뒤 Space' : stage.method === 'bolt' ? '초록 구간에서 Space · 4번 중 2번 실패하면 파손' : '기초판 위 작업 구역에서 E를 계속 누르세요';
    action = state.operating && !state.duo ? '크레인에서 내리기 · E' : state.manual?.kind === 'tamp' ? 'E를 길게 눌러 다지기' : state.manual ? '유리 설치 중 · Space 사용' : stage.method === 'crane' ? '크레인 탑승 · E' : stage.method === 'tamp' ? 'E를 유지해 작업 진행' : '직접 시공 시작 · E';
    enabled = labAtWork(state) || state.operating && !state.duo;
  }
  if(state.stage===3&&!state.roofAssembly?.ready&&(ready||state.roofAssembly?.active)){step='install';target=pad;title='지붕 패널 조립';detail='패널을 드래그하고 R로 회전 · Space로 잠금 고정 · 조립 후 크레인 1회';action=state.roofAssembly?.active?'조립판에서 패널을 맞춰 주세요':'지붕 조립 시작 · E';enabled=!state.roofAssembly?.active&&nearPad;}
  const assigned=state.operator||state.manualBy||state.roofBy;
  if(state.team&&assigned&&assigned!==state.workerId){
    if(state.carry.length){step='deliver';target=pad;title='다음 시공 자재 운반';detail='담당자가 작업하는 동안 모은 자재를 납품하세요';action='자재 내려놓기 · E';enabled=nearPad;}
    else if(state.stage===3){step='install';target=pad;title=state.roofBy?'다른 주민이 지붕 조립 중':'다른 주민이 크레인 조종 중';detail='완성한 지붕은 함께 볼 수 있어요';action='담당 주민 작업 중';enabled=false;}
    else{step='collect';target=supply;title='작업을 나눠 도와주세요';detail='다른 주민이 시공 중이에요. 다음 시공 자재를 운반할 수 있어요';action=`${supply.name} 줍기 · E`;enabled=nearSupply;}
  }
  if (state.done) { step = 'complete'; title = '서울아레나 완공'; detail = '완공 감상 후 화면을 드래그해 둘러보세요'; target = null; }
  return { step, title, detail, target, action, enabled: !!enabled && !state.done, supply,
    progress: Math.min(1, state.total / labTotalJobs(state)), landing: labTarget(state) };
}

export function labReport(state) {
  const attempts = state.perfect + state.good + state.misses;
  const accuracy = attempts ? Math.round((state.perfect + state.good) / attempts * 100) : 0;
  const stars = state.done ? accuracy >= 90 && state.perfect >= Math.ceil(labTotalJobs(state)/3) ? 3 : accuracy >= 65 ? 2 : 1 : 0;
  return { accuracy, stars, title: ['시공 중', '첫 완공을 축하해요', '믿음직한 시공팀', '서울아레나의 장인'][stars],
    time: `${Math.floor(state.elapsed / 60)}분 ${Math.floor(state.elapsed % 60)}초` };
}

// 첫 6초는 한 바퀴 감상, 이후에는 사용자가 고른 각도에서 멈춘다.
export function labTourPose(seconds, aspect = 1, angle = 0, zoom = 1) {
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const radius = Math.max(18, 11 / Math.min(1, ratio)) * Math.max(.8, Math.min(1.7, zoom));
  const a = angle + Math.min(6, Math.max(0, seconds)) / 6 * Math.PI * 2;
  return { x: Math.sin(a) * radius, y: radius * .65, z: Math.cos(a) * radius - 2.8,
    target: { x: 0, y: 1.8, z: -2.8 } };
}

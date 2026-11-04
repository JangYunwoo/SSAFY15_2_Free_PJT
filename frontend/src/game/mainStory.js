import { storyApi } from '../api/storyApi.js';
import { tasteAccess, tierLock, tierUnlocked } from './contentTiers.js';
import { STORY_MINIGAME } from './cameraGames.js';
import { walkingChallengeChecklist } from './walkingChallenge.js';
import { GYEONGBOK_LAP_CHECKPOINTS, gyeongbokLapIndex } from './gyeongbokLap.js';

export const AUTO_MOVE_LOCK_MESSAGE = '2단계에서 정면과 측면으로 첫 자동차를 만들면 자동 길안내가 열려요.';
export const GARAGE_LOCK_MESSAGE = "1단계 '서울 상경'을 마치면 첫 자동차를 만들 수 있어요.";

/** 미니게임 미션 안내: 강남역 무대 유나의 K-팝 포즈 챌린지(kpop) 한 판 (2026-11-02: 아무 카메라 게임 → 유나 춤 게임) */
export const MINIGAME_COPY = '2/4 미니게임 · 보리가 소개한 강남 유나의 춤 게임! 강남역 무대에서 연습생 유나의 「K-팝 포즈 챌린지」를 한 판 끝내 보자. 키보드로 해도 되지만, 카메라를 켜고 직접 몸으로 따라 추면 냥을 4배로 받아! 카메라가 없으면 키보드로 해도 인정돼.';

const COPY = {
  ARRIVE_GWANGHWAMUN: '오랜만이야! 고향에서 같이 놀던 김싸피야. 내가 먼저 동글서울에 자리 잡았어. 이제부터 네 서울 생활을 도와줄게.',
  REUNION_TALK: '야, 우리 진짜 오랜만이잖아! 옛날 이야기 좀 하고 가자 ㅋㅋ',
  TOUR_GWANGHWAMUN: '우선 나랑 경복궁을 시계방향으로 한 바퀴 걸어 보자. 광화문 왼쪽에서 출발해 담장 바로 바깥 잔디를 따라 서쪽 → 북쪽 → 동쪽 담을 돌고 광화문 오른쪽으로 오면 돼. 바닥의 반짝이는 화살표를 따라가!',
  OPEN_MAP: '이제 큰 지도를 열어 봐. M 키를 누르거나 오른쪽 위 지도를 클릭하면 돼. 가 보지 않은 곳은 회색이고 직접 방문하면 선명하게 열려.',
  WALK_TO_HONGDAE: '레미가 있는 홍대로 걸어가자! 바닥의 반짝이는 화살표를 따라 서쪽으로 쭉 가면 돼. 지하철은 다음 장에서 같이 타 보자.',
  EXPLORE_HONGDAE: '홍대 도착! 레미를 만나기 전에 홍대 거리를 둘러보자. 홍대 놀이터 · 인형뽑기 가게 · 홍대입구역 출구, 바닥의 노란 원 세 곳에 들러 봐.',
  TALK_TO_LOCAL: '홍대 코인노래방 레미와 취미와 쉬는 방법을 이야기하고 장소를 방문하자.',
  CREATE_STARTER_VEHICLE: '첫 자동차를 만들자! 차고에서 정면과 측면을 각각 직접 그리거나 이미지를 올려 3D 자동차로 만든 뒤 저장해. 두 모습을 모두 저장하면 자동 길안내가 열려.',
  RIDE_TO_BORI: '이제 돈 벌 차례! 보리는 왕십리역 근처 농부의마켓(경동시장)에 있어. 가까운 역에서 2호선을 타고 왕십리역에서 내리자. 걸어가거나 다른 방법으로 가도 보리와 이야기하면 돼.',
  SUBWAY_RIDE: '레미가 있는 홍대로 가자. 시청역에서 2호선을 타고 홍대입구역에서 내려! 시청역 입구는 광장 남쪽 계단이야. 지도에서 🚇 아이콘을 눌러도 돼.',
  LEARN_CONTROLS: '먼저 걸어 보고, 나와 대화하고, 지도를 열어 보자. 준비되면 알려 줘.',
  DISCOVER_FIRST_PLACE: '레미가 추천한 홍대 골목을 둘러봐. 코인노래방·인형뽑기·홍대공원·미용실 중 한 곳을 찾아보자. 다른 장소를 먼저 발견해도 인정돼!',
  EARN_FIRST_BELL: '배달·미니게임·낚시·농사를 하나씩 직접 해 보고, 각 일거리로 냥을 버는 법을 익히자.',
  TRY_DELIVERY: '1/4 배달 · 레미가 소개한 농부의마켓 보리에게 과일 심부름을 받고, 과일 10개를 전달해 보자. 보리가 강남 유나가 손 빠른 사람을 찾더라네.',
  MEET_YUNA: '배달 끝! 보리가 강남 유나가 손 빠른 사람을 찾더라네. 2호선을 타고 강남역 무대로 가서 유나를 만나 보자. 어떻게 가든 유나와 이야기하면 돼.',
  TRY_MINIGAME: MINIGAME_COPY,
  TRY_FISHING: '3/4 낚시 · 유나가 소개한 노량진 한강 낚시터 마도윤에게 배워 물고기를 한 마리 잡은 뒤, 수산시장 매입상에게 팔아 보자.',
  // 아직 물고기를 못 잡았을 때 김싸피가 먼저 들려주는 낚시 방법 (서버 단계는 TRY_FISHING 그대로)
  TRY_FISHING_LEARN: '3/4 낚시 · 먼저 바닷가나 한강 물가로 가 보자. 물가에 서면 「바다 낚시하기」나 「한강 낚시하기」가 떠. 선착장 근처에서는 낚시할 수 없어! E 키로 낚싯대를 꺼내고, Space나 마우스를 꾹 눌러 힘을 모았다가 떼면 던져져. 입질이 오면 바로 눌러서 끌어올리면 돼!',
  // 첫 물고기 뒤: 판매 안내 + 배낚시 팁 (서버: 출항권 없음 · 배 위도 물가와 같은 어종 · 같은 확률, 강 · 바다만 어종이 다름 · FishingBoatService.boatSpot · 던진 거리는 안 봄)
  TRY_FISHING_SELL: '3/4 낚시 · 잡았구나! 이제 노량진 수산시장 매입상에게 팔아 보자. 다음엔 수상택시를 타고 바다로 나가 봐. 출항권 없이 배를 멈추기만 하면 배 위에서 낚을 수 있어. 한강이랑 바다는 사는 물고기가 달라!',
  TRY_FARMING: '4/4 농사 · 광화문광장 옆 서울시청 민원실에서 생활 정착 지원금 520냥을 받고, 성북 동글서울 부동산 너구리에게 텃밭을 분양받자. 농장섬에서 보리와 씨앗을 사서 심고 물을 주면 오늘 할 일은 끝이야. 다 자란 작물은 다음 장에서 같이 거두자.',
  FARM_HARVEST: '보리와 약속한 수확 날이야. 농장섬 텃밭으로 가서 다 자란 작물을 하나 수확해 보자.',
  SELL_AT_BOOTH: '첫 수확 축하해! 수확한 작물을 농부의마켓 채소 부스에 팔면 1막 마무리로 이어져.',
  EARN_ACT1_INCOME: '네 가지 일거리를 다 해 봤구나! 이제 서울살이 첫 생활비를 모아 보자. 배달 · 미니게임 · 낚시 · 농사 중 세 가지 이상으로 순수입 2,000냥을 벌면 김싸피의 두 발 레이스로 이어져. 이 돈으로 첫 차를 사게 될 거야! 한 가지만 계속하면 보상이 조금씩 줄어드니 번갈아 해 봐.',
  WALKING_CHALLENGE: '김싸피와 두 발 레이스! 서울 7개 스팟을 시계방향으로 돌자. 중랑장미공원 → 천호 · 광진 → 성수대교 → 용산 → 마포 → 월드컵경기장 · 은평 → 강북 녹지를 지나 부릉부릉 자동차 매장 길음점이 결승점이야.',
  GET_DRIVING_LICENSE: '부릉이 기다리는 도봉 운전면허시험장에서 장내기능시험을 보자. 시험장의 노란 연습차를 빌려 주니 내 차가 없어도 돼. 일시정지·신호 정지·직각주차·속도 제한을 지키고, 판마다 나오는 깜짝 상황(횡단보도 · 돌발 · 갈림길)도 침착하게 넘기면 합격!',
  COMPLETE_FIRST_RACE: '면허 취득 축하해! 이제 도봉 레이싱 센터에서 카트 한 판, 일반전부터 달려 보자. 혼자 달려도 완주만 하면 돼.',
  COMPLETE_ITEM_RACE: '일반전 완주! 마지막으로 아이템전(아케이드)도 한 판 달려 보자. 아이템을 써서 완주하면 첫 자동차 단계 끝!',
  SAVE_FOR_FIRST_CAR: '첫 레이스 완주 축하해! 이제 첫 차값을 직접 모아 보자. 첫 레이스 뒤 배달 · 미니게임 · 낚시 · 농사 · 레이싱 같은 일거리로 순수입 2,000냥을 벌면 부릉이 매장에서 첫 차를 마련할 수 있어. 한 가지만 반복하면 보상이 줄어드니 번갈아 해 봐.',
  RECEIVE_FIRST_VEHICLE: '면허 합격! 이제 모은 냥으로 첫 차를 사자. 공짜 차는 없어 ㅋㅋ 차고(G) 그리기에서 타고 싶은 차를 그려 만들고 냥을 내고 저장하면 내 차가 돼. 냥이 모자라면 일거리로 조금 더 벌어 와!',
  CONSULT_REALTOR: '광화문 골목 복덕방 몽실 사장과 먼저 상담해 봐. 서울에 온 이유를 말하면 맞는 동네와 첫 대출을 설명해 줄 거야.',
  BUY_FIRST_HOME: '몽실 사장이 말한 대로 성북 동글서울 부동산 너구리에게 대출을 100냥 이상 끼고 첫 집을 사 보자.',
  PLACE_FIRST_FURNITURE: '김싸피가 빈집이면 썰렁하다네 ㅋㅋ 논현 가구점에서 가구를 하나 사서 [우리 집 가기]로 들어가 배치해 보자.',
  REPAY_STORY_LOAN: '동글서울 은행 창구에서 방금 받은 집 대출을 원하는 만큼 한 번 갚아 보자. 전부 갚지 않아도 돼.',
  SETTLE_UPKEEP: '집이랑 차엔 유지비가 들어. 이번 주(월요일 기준) 유지비를 내고도 지갑에 300냥 이상 남겨 보자. 모자라면 일거리로 조금 더 벌고 오면 돼.',
  BUILD_NPC_AFFECTION: '대출까지 갚았구나, 이제 진짜 동네 사람이네! 주민에게 말을 걸고 [🙋 부탁 있어?]를 눌러 부탁을 하나 받아 완료해 보자.',
  TRY_TEAM_SPORT: '집들이 전에 한강 오리배 한 판 어때? 혼자 타거나 방에 참가해 완주하면 돼. 사람이 없으면 봇과 달려도 인정!',
  FULFILL_NPC_COMMISSION: '이제 진짜 동네 사람이네! 주민에게 말을 걸고 [🙋 부탁 있어?]를 눌러 부탁을 하나 받아 완료해 보자. AI 창작은 하고 싶을 때 차고에서 자유롭게!',
  COMBINE_CLUES: '다섯 보물의 단서를 조합하면 마지막 명소가 드러나.',
  CLUE_JAMSIL: '마지막은 거창한 수수께끼가 아니야. 잠실 석촌호수로 가서 러버덕 정면 호숫가 가로등 옆 노란 원 안에 들어가 러버덕을 한 번 보고 오자.',
  EXPLORE_FINAL_LANDMARK: '석촌호수 러버덕 정면 호숫가의 노란 원 안에 들어가 러버덕을 바라보자.',
  COMPLETED: '러버덕까지 봤어! 비밀 창작 작업실과 데모데이가 열렸어.',
};

// 4/4 농사 세부 순서 (서버 snapshot.farmingStep: FUND → LAND → SEEDS → PLANT → HARVEST[물 주기 완료])
//  [코드, 체크리스트 번호, 체크리스트 문구, 김싸피 대사, 길 안내 종류(engine.guideMainStoryJob), 버튼 문구]
const FARMING_STEPS = [
  ['FUND', 1, '서울시청에서 지원금 520냥 받기', COPY.TRY_FARMING, 'farm_fund', '시청으로 길 안내'],
  ['LAND', 2, '부동산에서 농장 땅 사기', '4/4 농사 · 지원금 잘 받았지? ② 성북구 「동글서울 부동산」 너구리나 농장섬 농장 상점 주인에게 농장 빌딩 텃밭(500냥)을 분양받자. 그다음 ③ 씨앗을 사고 ④ 심고 물을 주면 오늘 농사는 끝이야.', 'farm_land', '부동산으로 길 안내'],
  ['SEEDS', 3, '농장에서 씨앗 사기', '4/4 농사 · 텃밭이 생겼어! ③ 수상택시로 농장섬에 가서 농장 상점 주인에게 상추 씨앗을 사자. 이제 ④ 심고 물만 주면 돼.', 'farm_seeds', '농장 상점으로 길 안내'],
  ['PLANT', 4, '심고 물 주기', '4/4 농사 · 씨앗을 샀구나. ④ 농장 빌딩 엘리베이터로 내 텃밭 층에 올라가 씨앗을 심고 물을 주자. 보리가 내일 같이 거두자고 했어.', 'farm_plant', '농장 빌딩으로 길 안내'],
  // 물까지 준 뒤(체크리스트 칸 없음: ①~④ 모두 완료로 보인다)
  ['HARVEST', null, '심고 물 주기 완료', '4/4 농사 · 물까지 잘 줬어! 오늘은 여기까지. 다 자라면 다음 장에서 보리와 같이 수확하자.', 'farm_harvest', '농장 빌딩으로 길 안내'],
];
/** 지금 농사 세부 단계 (TRY_FARMING 이고 서버가 farmingStep 을 줄 때만) → { code, index, line, kind, label } */
export function farmingGuide(snapshot) {
  if (snapshot?.currentStep !== 'TRY_FARMING') return null;
  const index = FARMING_STEPS.findIndex(([code]) => code === snapshot.farmingStep);
  if (index < 0) return null;
  const [code, , , line, kind, label] = FARMING_STEPS[index];
  return { code, index, line, kind, label };
}
/** 농사 체크리스트: ① 지원금 ② 땅 ③ 씨앗 ④ 심고 물 주기 (지금 단계 앞은 완료 · 물까지 주면 넷 다 완료) */
export function farmingChecklist(snapshot) {
  const guide = farmingGuide(snapshot);
  if (!guide) return [];
  return FARMING_STEPS.filter(([, number]) => number != null)
    .map(([code, number, label], i) => ({ code: `FARM_${code}`, number, label, done: i < guide.index, active: i === guide.index }));
}

// 끝나도 완료 카드를 띄우지 않는 단계: 바로 이어지는 미션의 시작일 뿐이라 카드가 뒤 미션 완료처럼 보임 (1102)
//  WALK_TO_HONGDAE: 홍대 도착 반경(14) 안에 노란 원 세 곳이 있어, 들어서자마자 첫 원을 밟을 즈음까지 카드가 떠 있었음 → '홍대 도착!' 토스트만
export const QUIET_DONE = new Set(['WALK_TO_HONGDAE']);

/**
 * 방금 끝낸 미션 (임무 카드 위 '미션 완료!' 연출). 같은 주인의 이전 스냅숏과 비교한다 (setOwner 가 스냅숏을 비우므로 첫 조회는 연출 없음).
 *  - 메인 단계가 다음으로 넘어가고 이전 단계가 완료 기록에 있으면 → { title: 끝낸 단계, next: 다음 단계 }
 *  - 4/4 농사 세부 순서가 앞으로 가면 → { title: 끝낸 칸 문구, next: 다음 칸 문구, sub: true }
 *  장이 끝나 축하 창(celebration)이 뜨는 때는 그 창이 맡으므로 띄우지 않는다.
 */
export function stepDoneOf(prev, next) {
  if (!prev || !next || prev.status !== 'ACTIVE' || pendingCompletion(next)) return null;
  if (prev.currentStep !== next.currentStep) {
    const finished = next.completedSteps?.some((item) => item.stepCode === prev.currentStep);
    if (!finished || !STEP_META[prev.currentStep] || QUIET_DONE.has(prev.currentStep)) return null;
    return { title: STEP_META[prev.currentStep][0], next: next.status === 'COMPLETED' ? null : STEP_META[next.currentStep]?.[0] || null };
  }
  if (next.currentStep === 'TRY_FARMING') {
    const from = FARMING_STEPS.findIndex(([code]) => code === prev.farmingStep);
    const to = FARMING_STEPS.findIndex(([code]) => code === next.farmingStep);
    if (from < 0 || to <= from) return null;
    return { title: FARMING_STEPS[to - 1][2], next: FARMING_STEPS[to][1] != null ? FARMING_STEPS[to][2] : null, sub: true };
  }
  return null;
}

/** 숨은 미션(사이드 미션)을 방금 끝냈는지: 이전엔 안 끝났고 이번 스냅샷에서 COMPLETED → { code, title, coins } (첫 로드 · 원래 끝난 건 null) */
export function sideDoneOf(prev, next) {
  if (!prev || !next) return null;
  const before = new Map((prev.sideMissions || []).map((item) => [item.code, item.status]));
  const done = (next.sideMissions || []).find((item) => item.status === 'COMPLETED' && before.has(item.code) && before.get(item.code) !== 'COMPLETED');
  return done ? { code: done.code, title: done.title, coins: Number(done.rewardCoins) || 0 } : null;
}
/** 숨은 미션 보너스 냥 보상 코드 — 메인 미션 완료 카드(+N냥)에는 섞지 않고 숨은 미션 잭팟 카드에서 따로 보여 준다 */
const SIDE_COIN_CODES = new Set(['SIDE_CASINO_BONUS']);

/** 끝낸 칸 번호를 묶은 칩 문구: [1,2,3,5] → "1~3, 5" (끝낸 칸이 없으면 '') */
export function doneRangeText(items = []) {
  const numbers = items.filter((item) => item.done && Number.isFinite(item.number)).map((item) => item.number).sort((a, b) => a - b);
  const groups = [];
  for (const n of numbers) {
    const last = groups.at(-1);
    if (last && n === last[1] + 1) last[1] = n; else groups.push([n, n]);
  }
  return groups.map(([a, b]) => (a === b ? `${a}` : `${a}~${b}`)).join(', ');
}

const STEP_META = {
  ARRIVE_GWANGHWAMUN: ['김싸피와 다시 만나기', '김싸피에게 말을 걸어 서울 생활 안내를 시작하자.'],
  REUNION_TALK: ['김싸피와 옛날 이야기', '김싸피가 너를 뭐라고 불렀는지, 어릴 때 뭐 하고 놀았는지 같이 떠올려 보자. 건너뛰어도 돼.'],
  TOUR_GWANGHWAMUN: ['경복궁 시계방향 한 바퀴 걷기', COPY.TOUR_GWANGHWAMUN, '좋아, 같이 걸어보자'],
  OPEN_MAP: ['큰 지도 직접 열어 보기', COPY.OPEN_MAP, '지도를 열어볼게'],
  WALK_TO_HONGDAE: ['걸어서 홍대 가기', COPY.WALK_TO_HONGDAE, '홍대로 걸어갈게'],
  EXPLORE_HONGDAE: ['홍대 거리 세 곳 둘러보기', COPY.EXPLORE_HONGDAE, '홍대를 둘러볼게'],
  TALK_TO_LOCAL: ['홍대 레미와 대화하기', COPY.TALK_TO_LOCAL, '레미에게 인사하고 올게'],
  RIDE_TO_BORI: ['지하철 타고 보리에게 가기', COPY.RIDE_TO_BORI],
  SUBWAY_RIDE: ['2호선 타고 홍대로 가기', COPY.SUBWAY_RIDE, '시청역으로 갈게'],
  LEARN_CONTROLS: ['걷기·대화·지도 연습 끝내기', COPY.LEARN_CONTROLS],
  DISCOVER_FIRST_PLACE: ['광화문 밖 첫 장소 직접 발견하기', COPY.DISCOVER_FIRST_PLACE, '직접 찾아보고 올게'],
  CREATE_STARTER_VEHICLE: ['정면·측면으로 첫 자동차 만들기', COPY.CREATE_STARTER_VEHICLE],
  EARN_FIRST_BELL: ['네 가지 일거리로 첫 냥 벌기', COPY.EARN_FIRST_BELL],
  TRY_DELIVERY: ['먹고살기 1/4 · 배달', COPY.TRY_DELIVERY],
  MEET_YUNA: ['강남역 무대 유나 만나기', COPY.MEET_YUNA],
  TRY_MINIGAME: ['먹고살기 2/4 · 미니게임', COPY.TRY_MINIGAME],
  TRY_FISHING: ['먹고살기 3/4 · 낚시', COPY.TRY_FISHING],
  TRY_FARMING: ['먹고살기 4/4 · 농사', COPY.TRY_FARMING],
  FARM_HARVEST: ['보리와 첫 작물 수확하기', COPY.FARM_HARVEST],
  SELL_AT_BOOTH: ['첫 작물을 농부의마켓에 팔기', COPY.SELL_AT_BOOTH],
  EARN_ACT1_INCOME: ['첫 생활비 2,000냥 모으기', COPY.EARN_ACT1_INCOME],
  WALKING_CHALLENGE: ['자동차보다 먼저, 두 발 레이스', COPY.WALKING_CHALLENGE],
  GET_DRIVING_LICENSE: ['운전면허 발급받기', COPY.GET_DRIVING_LICENSE],
  COMPLETE_FIRST_RACE: ['일반전 한 판 완주하기', COPY.COMPLETE_FIRST_RACE],
  COMPLETE_ITEM_RACE: ['아이템전 한 판 완주하기', COPY.COMPLETE_ITEM_RACE],
  SAVE_FOR_FIRST_CAR: ['첫 차값 2,000냥 직접 벌기', COPY.SAVE_FOR_FIRST_CAR],
  RECEIVE_FIRST_VEHICLE: ['냥을 내고 첫 차 사기', COPY.RECEIVE_FIRST_VEHICLE],
  CONSULT_REALTOR: ['몽실 사장과 집 상담하기', COPY.CONSULT_REALTOR],
  BUY_FIRST_HOME: ['동글서울에 첫 집 구매하기', COPY.BUY_FIRST_HOME],
  PLACE_FIRST_FURNITURE: ['내 집에 가구 배치하기', COPY.PLACE_FIRST_FURNITURE],
  REPAY_STORY_LOAN: ['집 대출 한 번 상환하기', COPY.REPAY_STORY_LOAN],
  SETTLE_UPKEEP: ['집 · 차 유지비 내고 300냥 남기기', COPY.SETTLE_UPKEEP],
  BUILD_NPC_AFFECTION: ['주민 부탁을 완료해 친밀도 쌓기', COPY.BUILD_NPC_AFFECTION],
  TRY_TEAM_SPORT: ['한강에서 오리배 한 판 완주하기', COPY.TRY_TEAM_SPORT],
  FULFILL_NPC_COMMISSION: ['주민이랑 친해지기', COPY.FULFILL_NPC_COMMISSION],
  COMBINE_CLUES: ['다섯 보물 단서 조합하기', COPY.COMBINE_CLUES],
  CLUE_JAMSIL: ['석촌호수 러버덕 한 번 보기', COPY.CLUE_JAMSIL],
  EXPLORE_FINAL_LANDMARK: ['석촌호수 러버덕 바라보기', COPY.EXPLORE_FINAL_LANDMARK],
  COMPLETED: ['서울쥐 메인 스토리 완료', COPY.COMPLETED],
};

/** 단계 코드 → 화면 제목 (스토리 검토 모드 라벨 등). 모르는 코드는 코드 그대로. */
export function stepTitle(step) { return STEP_META[step]?.[0] || step || ''; }

/**
 * 숫자로 보여 줄 단계 진행률 (서버 snapshot.stepProgress) → { label, current, target, ratio, note } 또는 null.
 * 1막 순수입 · 첫 차 저축: 순수입 / 목표 (1막은 수입 원장 종류도), 유지비: 지금 잔액 / (이번 주 유지비 + 남길 잔액).
 */
export function stepProgressView(snapshot) {
  if (snapshot?.currentStep === 'TOUR_GWANGHWAMUN') return gyeongbokLapProgress(snapshot.completedSteps);
  const p = snapshot?.stepProgress;
  if (!p || !(p.target > 0) || p.step !== snapshot.currentStep) return null;
  const n = (v) => Math.max(0, Number(v) || 0).toLocaleString();
  const ratio = Math.min(1, Math.max(0, p.current / p.target));
  if (p.step === 'SETTLE_UPKEEP') {
    // 이번 주에 이미 냈으면 남길 잔액만 모으면 완료 (서버 목표도 남길 잔액, 1102)
    if (p.settled) return { label: '지갑 / 남길 잔액', current: n(p.current), target: n(p.target), ratio,
      note: `이번 주 유지비는 냈어요. 지갑에 ${n(p.target)}냥 이상 모이면 완료돼요.` };
    return { label: '지갑 / 유지비 + 남길 잔액', current: n(p.current), target: n(p.target), ratio, note: `이번 주 유지비 ${n(p.bill)}냥` };
  }
  const note = p.sourcesTarget ? `수입 종류 ${Math.min(p.sources || 0, p.sourcesTarget)}/${p.sourcesTarget}` : null;
  return { label: p.step === 'SAVE_FOR_FIRST_CAR' ? '첫 레이스 뒤 순수입' : '1막 순수입', current: n(p.current), target: n(p.target), ratio, note };
}

/**
 * 경복궁 한 바퀴: 서버가 순서대로(시계방향) 인정한 체크포인트 수 / 6. 반대로 돌면 다음 칸이 인정되지 않아 차지 않는다.
 * 숫자는 서버 completedSteps 그대로 (체크포인트를 밟을 때마다 서버 스냅숏이 새로 와서 바로 찬다).
 */
function gyeongbokLapProgress(completedSteps = []) {
  const total = GYEONGBOK_LAP_CHECKPOINTS.length;
  const index = gyeongbokLapIndex(completedSteps);
  const done = index < 0 ? total : index;
  const next = GYEONGBOK_LAP_CHECKPOINTS[index];
  return { label: '경복궁 한 바퀴', current: `${done}`, target: `${total}`, unit: '곳', ratio: done / total,
    note: next ? `다음: ${next.label} (시계방향)` : null };
}

/** 서버 지금 단계 코드 → 체크리스트 칸 코드 (두 발 레이스: 단계는 WALKING_CHALLENGE, 완료 기록은 결승점 COMPLETE_WALKING_CHALLENGE) */
const TASK_OF_STEP = { WALKING_CHALLENGE: 'COMPLETE_WALKING_CHALLENGE' };

const LIVELIHOODS = [
  ['TRY_DELIVERY', '배달'],
  ['TRY_MINIGAME', '미니게임'],
  ['TRY_FISHING', '낚시'],
  ['TRY_FARMING', '농사'],
];
const LIVELIHOOD_CHAPTER_STEPS = new Set([
  'RIDE_TO_BORI', 'TRY_DELIVERY', 'MEET_YUNA', 'TRY_MINIGAME', 'TRY_FISHING', 'TRY_FARMING',
  'FARM_HARVEST', 'SELL_AT_BOOTH', 'EARN_ACT1_INCOME',
]);

const CHAPTER_TASKS = {
  1: [['MEET_KIMSSAFY', '김싸피 만나기'], ['REUNION_TALK', '김싸피와 옛날 이야기'], ['TOUR_GWANGHWAMUN', '경복궁 한 바퀴'], ['OPEN_MAP', '지도 열기'], ['WALK_TO_HONGDAE', '걸어서 홍대'], ['EXPLORE_HONGDAE', '홍대 둘러보기'], ['TALK_TO_LOCAL', '레미와 대화'], ['REPORT_FIRST_DISCOVERY', '김싸피에게 폰으로 보고']],
  2: [['CREATE_STARTER_VEHICLE', '정면·측면으로 첫 자동차 만들기']],
  3: [['RIDE_TO_BORI', '지하철로 보리에게'], ['TRY_DELIVERY', '배달'], ['MEET_YUNA', '강남 유나 만나기'], ['TRY_MINIGAME', '미니게임'], ['TRY_FISHING', '낚시'], ['TRY_FARMING', '농사'], ['FARM_HARVEST', '보리와 첫 수확'], ['SELL_AT_BOOTH', '농부의마켓 판매'], ['EARN_ACT1_INCOME', '첫 생활비 모으기'], ['COMPLETE_WALKING_CHALLENGE', '두 발 레이스'], ['GET_DRIVING_LICENSE', '면허 취득'], ['COMPLETE_FIRST_RACE', '일반전 완주'], ['COMPLETE_ITEM_RACE', '아이템전 완주']],
  4: [['CONSULT_REALTOR', '몽실 사장과 상담'], ['BUY_FIRST_HOME', '대출 끼고 집 구매'], ['REPAY_STORY_LOAN', '대출 한 번 상환'], ['SETTLE_UPKEEP', '유지비 내고 잔액 남기기'], ['TRY_TEAM_SPORT', '오리배 한 판']],
  5: [['FULFILL_NPC_COMMISSION', '주민 부탁 완료']],
  6: [['COMBINE_CLUES', '다섯 단서 조합'], ['CLUE_JAMSIL', '석촌호수 러버덕 보기'], ['UNLOCK_SECRET_STUDIO', '비밀 작업실 해금']],
};

// 장 끝 폰 보고: 김싸피가 폰으로 보내는 메시지 (main-story-v2-script.md 각 장 "폰 보고", 지금 있는 기능에 맞춘 고정 문구)
const PHASE_COMPLETION = {
  1: {
    title: '1단계 · 서울 상경 완료!',
    phone: ['서울섬 첫날 완전 잘했다 ㅋㅋ 홍대까지 걸어가서 레미도 만났네!', '이제 네 첫 자동차를 직접 만들자. 차고에서 정면과 측면을 모두 그리거나 이미지를 올리면 돼!', '정착 지원금 1,000냥은 내가 시청에 말해 놨어. 광화문광장 옆 서울시청 민원실에서 받아 가!'],
    next: '2단계 · 첫 자동차',
    nextDescription: '정면과 측면을 모두 입력해 첫 3D 자동차를 만들고 저장하자.',
    unlocks: ['차고 · 첫 자동차 제작', '창작·AI 제작'],
  },
  2: { title: '2단계 · 첫 자동차 완료!', phone: ['정면이랑 측면을 합치니까 진짜 네 차가 됐네 ㅋㅋ', '자동 길안내가 열렸어! 이제 지도에서 목적지를 고르면 편하게 찾아갈 수 있어.'], next: '3단계 · 먹고살기와 운전', nextDescription: '배달·미니게임·낚시·농사를 익히고 면허와 레이스에도 도전하자.', unlocks: ['자동 길안내 · 지도 목적지 이동'] },
  3: { title: '3단계 · 먹고살기와 운전 완료!', phone: ['일도 배우고 면허랑 레이스까지 끝냈다며? 네 차 진짜 잘 어울린다 ㅋㅋ', '이제 차도 있겠다… 서울섬에 네 집 하나 있어야 하지 않겠어?'], next: '4단계 · 서울 정착', nextDescription: '대출 끼고 첫 집을 마련하고, 집들이 전에 오리배도 한 판 타 보자.', unlocks: [] },
  4: { title: '4단계 · 서울 정착 완료!', phone: ['너 진짜 서울섬 사람 다 됐다. 네 집이 생겼다니 ㅋㅋ', '이제 동네 주민들이랑 친해질 차례야. 부탁 하나 들어줘 봐!'], next: '5단계 · 주민이랑 친해지기', nextDescription: '주민의 부탁을 하나 들어주고 친해지자. 창작 기능은 원할 때 자유롭게 써 봐도 돼.', unlocks: [] },
  5: { title: '5단계 · 주민이랑 친해지기 완료!', phone: ['부탁 들어준 주민이 엄청 고마워하더라 ㅋㅋ 이제 동네에서 너 모르는 사람 없겠다!', '보물 다섯 개 모았지? 보물마다 뭔가 적혀 있는 거… 한번 맞춰 봐.'], next: '6단계 · 마지막 구경', nextDescription: '모은 단서를 조합하고 석촌호수의 러버덕을 한 번 보자.', unlocks: [] },
  6: { title: '메인 스토리 완료!', emptyReward: '🪙 메인 스토리 완료 보상 1,000냥은 러버덕을 직접 보고 끝냈을 때 한 번 지급돼요. (검토 모드 · 운영 도구로 넘긴 완료는 지급하지 않아요)', phone: ['러버덕 봤지? 서울 구경은 이 정도면 충분해 ㅋㅋ', '서울섬에 온 거 환영해, 진짜로. 비밀 작업실도 열렸어!'], next: '새로운 서울 생활', nextDescription: '비밀 창작 작업실과 데모데이를 자유롭게 즐겨 보자.', unlocks: ['창작·AI 제작', '커뮤니티·데모데이'],
  },
};

const TREASURE_NAMES = ['첫', '두', '세', '네', '다섯', '여섯'];
// 서울 보물 여섯 개 (서버 보상 코드 SEOUL_TREASURE_1~6 순서). 1~5 는 남산을 가리키는 단서, 6 은 남산의 마지막 보물
export const SEOUL_TREASURES = Object.freeze([
  { name: '광화문 현판 조각', description: '광화문 현판에서 떨어진 작은 나무 조각 · 서울 생활을 시작한 광화문에서 받은 첫 단서' },
  { name: '청계광장 결승 깃발', description: '정면과 측면으로 첫 자동차를 완성한 기록 · 길을 넓혀 준 두 번째 단서' },
  { name: '농부의마켓 놋쇠 저울추', description: '처음 번 냥을 달아 본 시장 저울추 · 서울에서 먹고살고 운전하는 법을 익힌 세 번째 단서' },
  { name: '북촌 한옥 열쇠', description: '서울에 내 집을 마련하고 이웃을 맞은 증표 · 정착을 알리는 네 번째 단서' },
  { name: '을지로 공방 붓', description: '직접 그린 작품을 완성해 낸 창작자의 붓 · 마지막 길을 그려 줄 다섯 번째 단서' },
  { name: '석촌호수 러버덕 사진', description: '다섯 단서 끝에서 만난 커다란 노란 오리 · 복잡한 수수께끼 대신 남긴 서울 구경 사진' },
]);
// 차수 완료 스토리 체험 보상 (서버 StoryProgressionService ACT*_ 코드와 같아야 한다). 단계 → [보상 코드, 해금 등급]
export const ACT_REWARDS = Object.freeze({ 3: ['ACT1_C_EXPERIENCE', 'C'], 4: ['ACT2_B_EXPERIENCE', 'B'], 6: ['ACT3_A_CORE_LOOP', 'A'] });
/** 1장 서울 정착 지원금 (서버 StoryProgressionService.SEOUL_ARRIVAL_BONUS · 서울시청 민원실에서 받음) */
export const SEOUL_ARRIVAL_BONUS = 1_000;
function rewardsForPhase(chapter, rewards = []) {
  const codes = new Set([`SEOUL_TREASURE_${chapter}`]);
  if (chapter === 1) codes.add('SEOUL_ARRIVAL_BONUS');
  const [actCode, actTier] = ACT_REWARDS[chapter] || [];
  if (actCode) codes.add(actCode);
  return rewards.filter((reward) => codes.has(reward.code)).map((reward) => {
    if (reward.code.startsWith('SEOUL_TREASURE_')) return `🗝️ ${TREASURE_NAMES[chapter - 1]} 번째 서울 보물 · ${SEOUL_TREASURES[chapter - 1].name}`;
    if (reward.code === actCode && chapter === 6) return `🪙 메인 스토리 완료 보상${Number.isFinite(reward.amount) ? ` +${reward.amount.toLocaleString()}냥` : ''} · 🔓 ${actTier}급 전체 해금`;
    if (reward.code === actCode) return `🔓 ${actTier}급 전체 해금${Number.isFinite(reward.amount) ? ` · +${reward.amount.toLocaleString()}냥` : ''}`;
    // 서울 정착 지원금은 메일로 와서 서울시청 민원실에서 받는다 — 받기 전에는 금액(냥 내역)이 없다
    if (reward.code === 'SEOUL_ARRIVAL_BONUS' && !Number.isFinite(reward.amount)) return `🏛️ 서울 정착 지원금 ${SEOUL_ARRIVAL_BONUS.toLocaleString()}냥 · 서울시청 민원실에서 받기`;
    if (reward.type === 'COIN' && Number.isFinite(reward.amount)) return `🪙 정착 지원금 ${reward.amount.toLocaleString()}냥`;
    return null;
  }).filter(Boolean);
}

function pendingCompletion(snapshot) {
  const chapter = snapshot?.pendingCompletionChapters?.[0];
  const copy = PHASE_COMPLETION[chapter];
  const treasure = snapshot.claimedRewards?.some((reward) => reward.code === `SEOUL_TREASURE_${chapter}`) ? SEOUL_TREASURES[chapter - 1] : null;
  return copy ? { ...copy, chapter, treasure, rewards: rewardsForPhase(chapter, snapshot.claimedRewards) } : null;
}

// 김싸피 '그만 따라와도 돼' (1~3단계 동행 끄기): 이 기기에만, 플레이어별로 저장
const STAY_PREFIX = 'seoulisland.kimssafyStay.v1';
// 재회 대화 뒤 김싸피가 1장 대사에서 부르는 호칭 ({nick}, 없으면 캐릭터 이름 · 둘 다 없으면 부르지 않음)
const NICK_STEPS = new Set(['TOUR_GWANGHWAMUN', 'OPEN_MAP', 'WALK_TO_HONGDAE', 'EXPLORE_HONGDAE', 'TALK_TO_LOCAL', 'SUBWAY_RIDE', 'DISCOVER_FIRST_PLACE']);
// 재회 대화(1장 시작)를 지났는가: 옛 계정은 REUNION_TALK 완료 기록이 없어도 체크리스트에서 지난 일로 본다
const BEFORE_REUNION = new Set(['ARRIVE_GWANGHWAMUN', 'REUNION_TALK']);

export class MainStory {
  constructor(api = storyApi, storage = globalThis) {
    this.api = api; this.storage = storage; this.owner = null; this.snapshot = null; this.flight = null; this.listeners = new Set();
    this.generation = 0; this.requestVersion = 0; this.walletRefreshVersion = 0;
    this.fishCaught = false; // 낚시 단계(TRY_FISHING)에 들어온 뒤 물고기를 한 마리라도 잡았는가 (클라이언트 안내용)
    this.nick = null; this.playerName = null; // 재회 때 정한 호칭 (storyReunion.js 저장소가 채움) · 캐릭터 이름
  }
  setNick(nick) { if ((nick || null) !== this.nick) { this.nick = nick || null; this.emit(); } }
  setPlayerName(name) { this.playerName = name || null; }
  /** 김싸피가 부르는 말: 재회 호칭 → 캐릭터 이름 */
  callName() { return this.nick || this.playerName || ''; }
  line(step) { return COPY[step]; }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get = () => this.snapshot;
  emit() { for (const fn of this.listeners) fn(this.snapshot); }
  setOwner(owner) {
    if (owner === this.owner) return;
    this.generation += 1; this.requestVersion += 1;
    this.owner = owner; this.snapshot = null; this.stepDone = null; this.sideDone = null; this.flight = null; this.fishCaught = false; this.nick = null; this.emit();
  }
  setCardExpanded(expanded) {
    if (!this.snapshot || this.snapshot.cardExpanded === expanded) return;
    this.snapshot = { ...this.snapshot, cardExpanded: expanded };
    this.emit();
  }
  adopt(snapshot) {
    const done = stepDoneOf(this.snapshot, snapshot);
    const previousStep = this.snapshot?.currentStep;
    const advanced = snapshot?.status === 'ACTIVE' && this.snapshot?.status === 'ACTIVE'
      && ((previousStep !== snapshot.currentStep && snapshot.completedSteps?.some((step) => step.stepCode === previousStep))
        || (done?.sub && done.next));
    const cardExpanded = !!(advanced || this.snapshot?.cardExpanded);
    const knownCoins = new Set(this.snapshot?.claimedRewards?.filter((reward) => reward.type === 'COIN').map((reward) => reward.code) || []);
    // 단계를 끝내며 바로 받은 냥 (완료 카드의 +N냥 · 냥 날아가기). 메일로 오는 지원금은 메일에서 받을 때 따로
    const coins = (snapshot?.claimedRewards || []).filter((reward) => reward.type === 'COIN' && !knownCoins.has(reward.code) && !SIDE_COIN_CODES.has(reward.code))
      .reduce((sum, reward) => sum + (Number(reward.amount) || 0), 0);
    if (done) this.stepDone = { ...done, coins, key: (this.stepDoneSeq = (this.stepDoneSeq || 0) + 1) };
    const sideDone = sideDoneOf(this.snapshot, snapshot);
    if (sideDone) this.sideDone = { ...sideDone, key: (this.sideDoneSeq = (this.sideDoneSeq || 0) + 1) };
    const receivedCoin = snapshot?.claimedRewards?.some((reward) => reward.type === 'COIN' && !knownCoins.has(reward.code));
    if (receivedCoin) this.walletRefreshVersion += 1;
    if (snapshot?.currentStep !== 'TRY_FISHING') this.fishCaught = false;
    this.snapshot = snapshot ? { ...snapshot, cardExpanded, celebration: pendingCompletion(snapshot), walletRefreshVersion: this.walletRefreshVersion, stepDone: this.stepDone || null, sideDone: this.sideDone || null } : snapshot;
    this.emit(); return this.snapshot;
  }
  async acknowledgeCompletion() {
    const chapter = this.snapshot?.celebration?.chapter;
    if (!chapter) return this.snapshot;
    const generation = this.generation; const version = ++this.requestVersion;
    const snapshot = await this.api.acknowledgeCompletion(chapter);
    if (generation !== this.generation || version !== this.requestVersion) return this.snapshot;
    return this.adopt(snapshot);
  }
  async refresh() {
    if (!this.owner) return null;
    if (!this.flight) {
      const generation = this.generation; const version = ++this.requestVersion;
      const request = this.api.progress().then((s) => {
        if (generation !== this.generation || version !== this.requestVersion) return this.snapshot;
        return this.adopt(s);
      }).finally(() => { if (this.flight === request) this.flight = null; });
      this.flight = request;
    }
    return this.flight;
  }
  async mutate(method, ...args) {
    const generation = this.generation; const version = ++this.requestVersion;
    const snapshot = await this.api[method](...args);
    if (generation !== this.generation || version !== this.requestVersion) return this.snapshot;
    return this.adopt(snapshot);
  }
  meet() { return this.mutate('meetKimssafy'); }
  completeTour() { return this.mutate('completeGwanghwamunTour'); }
  gyeongbokLap(checkpoint) { return this.mutate('gyeongbokLap', checkpoint); }
  mapOpened() { return this.mutate('mapOpened'); }
  localNpcTalked() { return this.mutate('localNpcTalked'); }
  subwayRide(from, to) { return this.mutate('subwayRide', from, to); }
  hongdaeArrived() { return this.mutate('hongdaeArrived'); }
  hongdaeSpot(code) { return this.mutate('hongdaeSpot', code); }
  boriMet() { return this.mutate('boriMet'); }
  yunaMet() { return this.mutate('yunaMet'); }
  optIn() { return this.mutate('optIn'); }
  tutorial() { return this.mutate('tutorialComplete'); }
  /** 운전면허 장내기능시험 합격 신고 (licenseTestRun.js · 서버가 연 판 번호) */
  license(attemptId) { return this.mutate('license', attemptId); }
  combineClues() { return this.mutate('combineClues'); }
  rubberDuckViewed() { return this.mutate('rubberDuckViewed'); }
  walkingChallenge() { return this.mutate('walkingChallenge'); }
  receiveFirstVehicle() { return this.mutate('receiveFirstVehicle'); }
  /** 이번 주 집 · 차 유지비 내기 (금액은 서버가 정함) → 진행 다시 받기 */
  async settleUpkeep() { const result = await this.api.settleUpkeep(); await this.refresh(); return result; }
  /** 김싸피 '나중에 진행할게' — 스토리 · 동행만 멈추고 자유 탐색 · 대화 · 해금 콘텐츠는 그대로 */
  pause() { return this.mutate('pause'); }
  /** 멈춘 차수 · 단계부터 다시 진행 */
  resume() { return this.mutate('resume'); }
  /** 낚시 단계 시작(TRY_MINIGAME 완료) 이후 잡은 생선 — 방금 낚았거나, 가방(서버 보관함)에 그 뒤로 잡은 생선이 있으면 판매 안내로 바꾼다 */
  noteFishCaught() { if (this.snapshot?.currentStep === 'TRY_FISHING' && !this.fishCaught) { this.fishCaught = true; this.emit(); } }
  async syncFishCatch(inventory) {
    if (this.snapshot?.currentStep !== 'TRY_FISHING' || this.fishCaught) return this.fishCaught;
    const since = Date.parse(this.snapshot.completedSteps?.find((item) => item.stepCode === 'TRY_MINIGAME')?.completedAt || '') || 0;
    const { items = [] } = await inventory().catch(() => ({}));
    if (items.some((fish) => !since || !(Date.parse(fish.caughtAt) < since))) this.noteFishCaught();
    return this.fishCaught;
  }
  paused() { return this.snapshot?.status === 'PAUSED'; }
  /** 1~3단계 김싸피 동행 중인가 (스토리는 그대로, 따라오기만 끔) */
  following() {
    if (!this.owner) return true;
    try { return (this.storage.localStorage ?? this.storage).getItem(`${STAY_PREFIX}:${this.owner}`) !== '1'; }
    catch { return true; }
  }
  setFollowing(on) {
    if (!this.owner) return;
    try {
      const store = this.storage.localStorage ?? this.storage;
      if (on) store.removeItem(`${STAY_PREFIX}:${this.owner}`); else store.setItem(`${STAY_PREFIX}:${this.owner}`, '1');
    } catch { /* 저장이 막혀 있으면 이번에도 그대로 따라옴 */ }
    this.emit();
  }
  unlocked(code) { return !this.snapshot?.enrolled || this.snapshot.unlockedContent?.includes(code); }
  /** 지금 임무가 잠긴 콘텐츠를 잠깐 열어 주는가 (서버 missionContent · 예: 4/4 농사의 부동산 텃밭 분양) */
  missionAllows(code) { return !!this.snapshot?.missionContent?.includes(code); }
  /** 자동 이동(지도 · 수첩 · 퀘스트 · 자동 운전): 2단계 첫 자동차를 마치면 열림 (서버 unlockedContent AUTO_MOVE) */
  autoMoveUnlocked() { return this.unlocked('AUTO_MOVE'); }
  /** 내 차고 · 기본 차: 2단계 진입부터 열림 (서버 unlockedContent GARAGE) */
  garageUnlocked() { return this.unlocked('GARAGE'); }
  /** 콘텐츠 등급(C/B/A)이 열렸는가 */
  unlockedTier(tier) { return tierUnlocked(this.snapshot, tier); }
  /** 등급 잠금 문구 ("1차 메인 완료 후 C급 해금") 또는 null (열림 · 임무 예외 · 게이트 꺼짐) */
  tierLock(code) { return tierLock(this.snapshot, code); }
  /** 잠긴 콘텐츠의 맛보기·길 안내 상태. 잠기지 않았으면 null. */
  tasteAccess(code) { return tasteAccess(this.snapshot, code); }
  mission() {
    const s = this.snapshot;
    const step = s?.currentStep || 'ARRIVE_GWANGHWAMUN';
    const [title, metaObjective] = STEP_META[step] || ['새로운 임무 확인하기', COPY[step] || '김싸피에게 말을 걸어 다음 안내를 확인해 보자.'];
    const objective = step === 'TRY_MINIGAME' ? this.line(step) : farmingGuide(s)?.line || metaObjective;
    const phase = s?.phases?.find((item) => item.status === 'ACTIVE') || s?.phases?.find((item) => item.chapter === s?.currentChapter);
    const completed = new Set(s?.completedSteps?.map((item) => item.stepCode) || []);
    // 메인 스토리를 끝냈으면 6장 체크는 모두 완료 (운영 도구 · 검토 모드로 끝낸 계정은 '비밀 작업실 해금' 기록이 없다 · #19)
    const finished = s?.status === 'COMPLETED';
    const done = (code) => finished || completed.has(code) || (code === 'REUNION_TALK' && completed.has('MEET_KIMSSAFY') && !BEFORE_REUNION.has(step));
    // 지금 단계보다 앞 칸은 완료 기록이 없어도 끝난 것으로 본다: 나중에 끼운 단계(유지비 · 두 발 레이스)나 운영 도구로
    // 건너뛴 계정이 끝난 칸을 '진행 중'으로 보지 않게. 진행 중 칸은 지금 단계 하나뿐 (못 찾을 때만 첫 미완료 칸)
    const tasks = CHAPTER_TASKS[s?.currentChapter] || [];
    const at = tasks.findIndex(([code]) => code === (TASK_OF_STEP[step] || step));
    const passed = (code, index) => done(code) || (at >= 0 && index < at);
    const checklist = tasks.map(([code, label], index, all) => ({
      code, label, number: index + 1, done: passed(code, index),
      active: !passed(code, index) && (at >= 0 ? index === at : all.slice(0, index).every(([previous], i) => passed(previous, i))),
    }));
    return {
      eyebrow: s?.status === 'COMPLETED' ? '메인 스토리 완료' : `${s?.currentChapter || 1}단계${phase?.title ? ` · ${phase.title}` : ''}`,
      title,
      objective,
      reminder: s?.status === 'COMPLETED' ? '새로 열린 콘텐츠를 자유롭게 즐겨 보세요.'
        : s?.status === 'PAUSED' ? '잠시 쉬는 중이에요. 김싸피에게 다시 말을 걸면 여기서부터 이어서 진행해요.'
          : '완료할 때까지 이 목표를 계속 안내해 줄게.',
      jobs: s?.currentChapter === 3 && LIVELIHOOD_CHAPTER_STEPS.has(s.currentStep) ? LIVELIHOODS.map(([code, label], index) => ({
        code, label, number: index + 1, done: completed.has(code), active: s.currentStep === code,
      })) : [],
      checklist,
      walking: step === 'WALKING_CHALLENGE' && !completed.has('COMPLETE_WALKING_CHALLENGE') ? walkingChallengeChecklist(s?.completedSteps) : [],
      farming: farmingChecklist(s),
      sideMission: s?.sideMissions?.find((item) => item.status !== 'COMPLETED') || s?.sideMissions?.[0] || null,
    };
  }
  presentation() {
    const s = this.snapshot;
    if (!s?.enabled || !s.enrolled || !s.kimssafyTutorialEnabled) return null;
    if (s.status === 'PAUSED') {
      return { speech: `다시 왔구나! ${s.act ? `${s.act}차 메인` : '메인 스토리'}은 멈춰 둔 곳 그대로 기다리고 있어. 이어서 진행할까? 그냥 이야기만 나눠도 좋아.`,
        mission: this.mission(), buttons: [{ action: 'main_story_resume', label: '이어서 진행할게' }] };
    }
    const buttons = [];
    const completed = new Set(s.completedSteps?.map((item) => item.stepCode) || []);
    if (['TOUR_GWANGHWAMUN', 'OPEN_MAP', 'WALK_TO_HONGDAE', 'EXPLORE_HONGDAE', 'TALK_TO_LOCAL', 'SUBWAY_RIDE', 'DISCOVER_FIRST_PLACE'].includes(s.currentStep)) {
      buttons.push({ action: 'main_story_accept', label: STEP_META[s.currentStep][2] });
    }
    const legacyHome = s.currentStep === 'BUY_FIRST_HOME' && completed.has('BUY_FIRST_HOME');
    const jobs = { RIDE_TO_BORI: ['subway_bori', '가까운 역으로 길 안내'], TRY_DELIVERY: ['delivery', '보리에게 길 안내'], MEET_YUNA: ['gangnam', '유나에게 길 안내'], TRY_MINIGAME: ['minigame', '가까운 미니게임 찾기'],
      TRY_FISHING: this.fishCaught ? ['fishing', '노량진으로 길 안내'] : ['fishing_spot', '가까운 낚시터로 길 안내'], TRY_FARMING: ['farming', '농장섬 가는 길 보기'],
      FARM_HARVEST: ['farm_harvest', '농장 빌딩으로 길 안내'], SELL_AT_BOOTH: ['market_booth', '농부의마켓으로 길 안내'], CREATE_STARTER_VEHICLE: ['garage_draw', '차고에서 첫 차 만들기'], RECEIVE_FIRST_VEHICLE: ['garage_draw', '차고에서 첫 차 그리기'],
      CONSULT_REALTOR: ['realtor', '몽실 사장에게 길 안내'], BUY_FIRST_HOME: legacyHome ? ['bank', '은행에서 100냥 빌리기'] : ['realty', '부동산으로 길 안내'],
      PLACE_FIRST_FURNITURE: ['furniture_shop', '가구점으로 길 안내'], REPAY_STORY_LOAN: ['bank', '은행으로 길 안내'],
      SAVE_FOR_FIRST_CAR: ['delivery', '일거리 찾으러 가기'],
      TRY_TEAM_SPORT: ['duckboat', '오리배 선착장으로 길 안내'] };
    const farm = farmingGuide(s);
    if (farm) jobs.TRY_FARMING = [farm.kind, farm.label];
    if (jobs[s.currentStep]) buttons.push({ action: `main_story_job_${jobs[s.currentStep][0]}`, label: jobs[s.currentStep][1] });
    if (s.currentStep === 'REUNION_TALK') buttons.push({ action: 'main_story_reunion', label: '옛날 이야기 하자' });
    if (s.currentStep === 'WALKING_CHALLENGE') buttons.push({ action: 'main_story_walking', label: '두 발 레이스 길 안내' });
    if (s.currentStep === 'GET_DRIVING_LICENSE') buttons.push({ action: 'main_story_license', label: '면허 시험 보러 가기' });
    if (s.currentStep === 'COMBINE_CLUES') buttons.push({ action: 'main_story_combine_clues', label: '보물 단서 조합하기' });
    const hint = s.assistLevel >= 2 ? '\n보조 옵션이 열렸어. 표시된 넓은 범위부터 천천히 확인해 봐.'
      : s.assistLevel >= 1 ? '\n힌트: 지도 안개 경계를 따라가면 다음 발견 지점을 찾기 쉬워.' : '';
    const firstTreasure = s.claimedRewards?.some((reward) => reward.code === 'SEOUL_TREASURE_1');
    // 2단계 첫 일거리(배달) 때만 한 번 — 이후 대화마다 반복하지 않는다
    const phaseTwoIntro = s.currentChapter === 3 && s.currentStep === 'TRY_DELIVERY'
      ? `서울 상경은 끝났어! ${firstTreasure ? `첫 번째 보물 「${SEOUL_TREASURES[0].name}」도 챙겼지. ` : ''}정착 지원금 1,000냥은 광화문광장 옆 서울시청 민원실에서 받아 가. ${firstTreasure ? '그 조각은 광화문 현판에서 떨어진 작은 나무 조각인데, 서울 생활을 시작한 광화문에서 받은 첫 단서야. ' : ''}이제 배달, 미니게임, 낚시, 농사를 순서대로 직접 해 보자. `
      : '';
    const base = s.currentStep === 'TRY_FISHING' ? (this.fishCaught ? COPY.TRY_FISHING_SELL : COPY.TRY_FISHING_LEARN) : farm?.line || this.line(s.currentStep);
    const call = s.currentChapter === 1 && NICK_STEPS.has(s.currentStep) ? this.callName() : '';
    const line = call && base ? `${call}! ${base}` : base;
    if (s.status === 'ACTIVE' && s.currentChapter <= 3) {
      buttons.push(this.following() ? { action: 'main_story_stay', label: '그만 따라와도 돼' } : { action: 'main_story_follow', label: '다시 같이 가자' });
    }
    if (s.status === 'ACTIVE') buttons.push({ action: 'main_story_pause', label: '나중에 진행할게' });
    return { speech: `${phaseTwoIntro}${line || COPY.ARRIVE_GWANGHWAMUN}${hint}`, mission: this.mission(), buttons };
  }
  objective() { return this.line(this.snapshot?.currentStep) || COPY.ARRIVE_GWANGHWAMUN; }
  /** 지금 메인 스토리 미니게임 미션 중이고 이 게임이 미션 판인가 (유나의 K-팝 포즈 챌린지 · 해 본 적 있어도 인정) */
  minigameMission(game) {
    const s = this.snapshot;
    return !!s?.enabled && !!s.enrolled && s.status === 'ACTIVE' && s.currentStep === 'TRY_MINIGAME' && game === STORY_MINIGAME;
  }
}

export const mainStory = new MainStory();

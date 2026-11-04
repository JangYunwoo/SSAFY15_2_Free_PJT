// ============================================================
//  🎬 첫 튜토리얼 대본 (firstTutorial.js 가 연출): 장면 · 길이 · 김싸피 대사 · 조작 안내
//  three.js 없이 읽히게 따로 둠 (tests/firstTutorial.test.js)
// ============================================================
export const SPEAKER = '김싸피';
export const STATION_NAME = '서울섬역';
export const SKIP_NOTE = '메뉴의 ‘튜토리얼 다시 보기’에서 언제든 다시 볼 수 있어요';
export const TALK_GOAL = {
  title: '김싸피에게 걸어가서 말 걸기',
  pc: 'WASD 또는 방향키로 걷기 · 가까이 가서 E',
  touch: '왼쪽 아래 조이스틱으로 걷기 · 말 걸기 버튼',
};

// 장면마다 카메라 이동 3~6초, 이후 대화 입력까지 정지 · 대사는 자막 한 줄
// badge: 화면 가운데 작은 알림 · cut: 다른 곳으로 넘어가며 짧게 어두워짐
export const ARRIVAL_SHOTS = [
  { id: 'arrive', secs: 5, line: '어서 와! 여기가 서울섬역이야.' },
  { id: 'greet', secs: 4, line: '시골에서 막 올라왔지? 나는 섬 안내를 맡은 김싸피야.' },
];
export const TOUR_SHOTS = [
  { id: 'hello', secs: 4, line: '반가워! 서울섬에서 지내는 법, 짧게 보여 줄게.' },
  { id: 'map', secs: 5, line: '지도에 노란 별 보이지? 거기서 미니게임을 하면 냥을 벌 수 있어.' },
  { id: 'fish', secs: 4, line: '바다에선 낚시를 하고,', cut: true },
  { id: 'farm', secs: 4, line: '농장섬에선 작물을 키울 수 있어.', cut: true },
  { id: 'sellFish', secs: 3, line: '잡은 물고기는 노량진 수산시장에,', badge: '🐟 +90냥', cut: true },
  { id: 'sellCrop', secs: 3, line: '키운 작물은 농장 상점에 팔고,', badge: '🍅 +60냥', cut: true },
  { id: 'market', secs: 3, line: '농부의마켓에서도 팔 수 있어.', badge: '🥬 +45냥', cut: true },
  { id: 'salon', secs: 4, line: '번 냥으로 홍대 미용실에서 머리를 바꾸고,', badge: '✂️ 새 머리!', cut: true },
  { id: 'boutique', secs: 4, line: '성수동에선 옷을 살 수 있어. 짜잔, 새우튀김옷!', badge: '🍤 짜잔!', cut: true },
  { id: 'lotto', secs: 6, line: '은행에선 로또도 살 수 있어. 한 장 500냥! 매일 오후 5시 추첨에서 1등이 꼭 나오고, 1등은 4,000냥이야. 당첨되면 은행에 와서 받아 가!', badge: '🎱 1등 4,000냥', cut: true },
  { id: 'realty', secs: 4, line: '냥을 차곡차곡 모았다면 부동산에서 내 집을 골라 봐.', cut: true },
  { id: 'loan', secs: 4, line: '조금 모자라도 괜찮아. 모자란 만큼은 은행이 빌려줘!', badge: '🏦 대출 → 🏠 내 집', cut: true },
  { id: 'taxi', secs: 5, line: '멀리 갈 땐 선착장에서 수상택시를 타. 물 위 어디든 직접 몰 수 있어.', cut: true },
  // 폰 택시: 화면에 폰 카드 (택시 앱을 눌러 갈 곳 고르기 · FirstTutorial.jsx PhoneCabCard) · 실제로는 P → 🚕 택시 (또는 T)
  { id: 'cab', secs: 5, line: '땅 위에선 폰으로 🚕 택시를 불러! 갈 곳만 고르면 바로 데려다줘.', badge: '📱 → 🚕 택시', cut: true },
  // 추억: 광화문광장 분수 앞에서 친구들과 단체 사진 → 찰칵 → 그 순간 화면이 폴라로이드로 (실제로는 폰 📷 카메라)
  { id: 'photo', secs: 5, line: '친구들이랑 📷 사진도 찍어 봐. 서울섬에서의 추억이 하나씩 쌓일 거야!', cut: true },
  { id: 'back', secs: 6, line: '자, 이제 네 차례야! 궁금한 게 생기면 언제든 나한테 말 걸어.', cut: true },
];
const ENGLISH = Object.freeze({
  speaker: 'Kim SSAFY',
  stationName: 'Seoul Island Station',
  skipNote: 'You can replay this anytime from “Replay Tutorial” in the menu.',
  talkGoal: Object.freeze({
    title: 'Walk over and talk to Kim SSAFY',
    pc: 'Walk with WASD or the arrow keys · Press E nearby',
    touch: 'Walk with the lower-left joystick · Tap the Talk button',
  }),
  arrivalShots: Object.freeze([
    { id: 'arrive', secs: 5, line: 'Welcome! This is Seoul Island Station.' },
    { id: 'greet', secs: 4, line: 'Just arrived from the countryside? I’m Kim SSAFY, your island guide.' },
  ]),
  tourShots: Object.freeze([
    { id: 'hello', secs: 4, line: 'Nice to meet you! Here’s a quick tour of life on Seoul Island.' },
    { id: 'map', secs: 5, line: 'See the yellow stars on the map? Play minigames there to earn Nyang.' },
    { id: 'fish', secs: 4, line: 'You can fish out at sea,', cut: true },
    { id: 'farm', secs: 4, line: 'and grow crops on Farm Island.', cut: true },
    { id: 'sellFish', secs: 3, line: 'Sell your fish at Noryangjin Fish Market,', badge: '🐟 +90 Nyang', cut: true },
    { id: 'sellCrop', secs: 3, line: 'sell crops at the farm shop,', badge: '🍅 +60 Nyang', cut: true },
    { id: 'market', secs: 3, line: 'or trade them at the Farmers Market.', badge: '🥬 +45 Nyang', cut: true },
    { id: 'salon', secs: 4, line: 'Spend your Nyang on a new hairstyle at the Hongdae salon,', badge: '✂️ New hair!', cut: true },
    { id: 'boutique', secs: 4, line: 'or buy clothes in Seongsu. Look, a fried-shrimp outfit!', badge: '🍤 Ta-da!', cut: true },
    { id: 'lotto', secs: 6, line: 'The bank sells lottery tickets for 500 Nyang. A winner is drawn every day at 5 PM, and first prize is 4,000 Nyang. Claim prizes at the bank!', badge: '🎱 First prize: 4,000 Nyang', cut: true },
    { id: 'realty', secs: 4, line: 'Once you’ve saved enough Nyang, visit the real-estate office and choose a home.', cut: true },
    { id: 'loan', secs: 4, line: 'A little short? The bank can lend you the rest!', badge: '🏦 Loan → 🏠 Your home', cut: true },
    { id: 'taxi', secs: 5, line: 'For trips across the water, take a water taxi from a pier and steer it anywhere.', cut: true },
    { id: 'cab', secs: 5, line: 'On land, call a 🚕 taxi from your phone. Pick a destination and it will take you there.', badge: '📱 → 🚕 Taxi', cut: true },
    { id: 'photo', secs: 5, line: 'Take 📷 photos with friends too. You’ll collect memories all over Seoul Island!', cut: true },
    { id: 'back', secs: 6, line: 'Now it’s your turn! Come talk to me whenever you have a question.', cut: true },
  ]),
});

export function tutorialScript(language = 'ko') {
  if (String(language).toLowerCase().startsWith('en')) return ENGLISH;
  return {
    speaker: SPEAKER,
    stationName: STATION_NAME,
    skipNote: SKIP_NOTE,
    talkGoal: TALK_GOAL,
    arrivalShots: ARRIVAL_SHOTS,
    tourShots: TOUR_SHOTS,
  };
}
export const STEPS = ['ARRIVAL', 'TALK', 'TOUR', 'DONE'];
export const shotsSeconds = (shots) => shots.reduce((s, x) => s + x.secs, 0);

// 둘레가 트인 쪽 (가게 문 앞에서 바깥 방향): 16 방향 중 걸을 수 있는 점이 가장 많은 쪽
//  (가장 많이 트인 방향이 여럿이면 그 가운데 = 평균 방향 → 문 정면)
export function openSide(canWalk, x, z) {
  const dirs = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
    let n = 0;
    for (const r of [1.2, 2, 2.8, 3.6, 4.4]) if (canWalk(x + dx * r, z + dz * r)) n++;
    dirs.push({ x: dx, z: dz, n });
  }
  const top = Math.max(...dirs.map((d) => d.n));
  let sx = 0, sz = 0;
  for (const d of dirs) if (d.n === top) { sx += d.x; sz += d.z; }
  const len = Math.hypot(sx, sz);
  if (len < 1e-6) return dirs.find((d) => d.n === top) || { x: 0, z: 1 }; // 사방이 똑같이 트임
  return { x: sx / len, z: sz / len };
}

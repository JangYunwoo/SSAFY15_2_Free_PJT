import { npcLook } from './character.js';

// ============================================================
//  🌃 AI 주민 6인방 (4번 작업 3단계, 설계 문종빈/1031/4번작업-AI-NPC-1단계-6인방설계-완료.md 2장)
//  - 생활 · 말 · 목소리 값은 서버 데이터 (backend/src/main/resources/npc/people/{code}.json · notes/{code}/ · voices.json)
//  - 여기는 화면 정의만: 생김새(기존 캐릭터 파츠 조합 — 나중에 관리자 생김새 편집으로 고침) · 이름표 색 · 고정 문구 · 시작 자리
//  - 시작 자리 home = 그 주민 집 지점 (world.json spots 와 같은 near). 계획표가 오면 npcWalker 가 계획표 자리로 바로 옮김
//  - pitch = voices.json browser.pitch (남자는 브라우저에 남자 목소리가 없을 때 쓰는 pitchIfNoMatch) — 계획표가 오면 people.{code}.voice
//    (voices.json 프로필)가 def.voice 로 붙고(6단계, npcVoiceProfile.adoptVoices) 그때부터 브라우저 목소리는 프로필 · 섬 시각별 변화로 읽는다
// ============================================================

const human = (look, extra) => ({ ...npcLook({ ...look }), ...extra });
const ui = (o) => ({ ...o, queue: (n) => o.queue.replace('{n}', n) });

export const SIX_NPCS = [
  {
    code: 'seohyun', name: '민서현', tag: '#B14FE0', pitch: 1.35,
    home: 'hongdae.studio', near: ['hongdaePark', -21.0, 16.5],
    // 오버사이즈 후드티 · 카고 팬츠 · 은 귀걸이 (헤드폰 대신) · 단발
    look: human({ shirt: '#c3a6ff', pants: '#6b6b4e', hair: '#e8e2f0', skin: '#ffdcbf', hairStyle: 'bob', shoe: '#2b2b33' },
      { gender: 'f', top: 'hoodie_ivory_pocket', bottom: 'shorts_cargo_brown', faceAcc: 'earring_silver_ring', neckAcc: 'necklace_crystal_pendant', eyes: 'sleepy', mouth: 'smile' }),
    ...ui({
      lines: ['헐 왔어? 무슨 얘기든 해, 다 들어 줄게!'],
      fallback: ['헐, 지금은 말이 잘 안 나온다. 조금 있다 그림 얘기 하자!', '음, 그건 내가 잘 모르는 얘기다. 그림이나 홍대 얘기면 자신 있는데!'],
      guest: '주민 등록부터 하고 와! 그다음에 같이 놀자.', busy: '잠깐잠깐, 숨 좀 쉬고!',
      queue: '지금 다른 친구랑 얘기 중이야. 조금만 기다려 줘! (대기 {n}번째)',
      resting: '나 잠깐 영감 충전 좀 할게. 이따 다시 와!', missed: '음악 소리 때문에 못 들었어. 다시 말해 줘!', stuck: '어, 스프레이가 막혔다… 조금 있다 다시 하자.',
    }),
  },
  {
    code: 'yujin', name: '한유진', tag: '#3F7F6E', pitch: 0.95,
    home: 'bukchon.hanok', near: ['gyeongbok', 7.8, -9.5],
    // 단정한 블라우스 · 긴 치마 · 꽃 노리개 핀 · 긴 생머리
    look: human({ shirt: '#f4efe4', pants: '#2f3f5a', hair: '#1f1612', skin: '#f6d8bf', hairStyle: 'long', shoe: '#5a4636' },
      { gender: 'f', top: 'blouse_pintuck', bottom: 'skirt_long_navy', hat: 'hairpin_flower_pearl', outer: 'cardigan_sage', eyes: 'calm', mouth: 'small' }),
    ...ui({
      lines: ['어서 와요. 천천히 얘기해요, 들을게요.'],
      fallback: ['음, 지금은 생각이 잘 정리가 안 돼요. 조금 있다 다시 이야기해요.', '그건 제가 잘 모르는 이야기예요. 경복궁이나 옛날 기록 얘기라면 자신 있어요.'],
      guest: '주민 등록부터 하고 오세요. 그다음에 차 한잔해요.', busy: '조금만 천천히요. 다 듣고 있어요.',
      queue: '지금 다른 분과 얘기 중이에요. 잠시만 기다려 줄래요? (대기 {n}번째)',
      resting: '잠깐 숨을 고를게요. 이따 다시 와요.', missed: '바람 소리에 놓쳤어요. 한 번만 더 말해 줄래요?', stuck: '어머, 발이 안 떨어지네요. 조금 있다 다시 해요.',
    }),
  },
  {
    code: 'dohyun', name: '강도현', tag: '#D2553A', pitch: 0.6,
    home: 'seongsu.loft', near: ['seongsu', 52.8, 11.8],
    // 레이싱 재킷(봄버) · 볼캡 · 하이탑 · 짧은 머리
    look: human({ shirt: '#2f2f36', pants: '#3a3f4a', hair: '#2b1d14', skin: '#f2c29b', hairStyle: 'short', shoe: '#ffffff' },
      { gender: 'm', top: 'tee_charcoal', outer: 'bomber_khaki', bottom: 'jeans_ripped_charcoal', hat: 'cap_red', shoes: 'shoes_hightop_khaki', eyes: 'smug', mouth: 'smile', brows: 'thick' }),
    ...ui({
      lines: ['오, 왔어? 편하게 말해, 다 들어 줄게.'],
      fallback: ['잠깐, 지금 머리가 안 돌아간다. 조금 있다 다시 얘기하자.', '그건 내가 잘 모르는 얘기네. 옷이나 카트 얘기면 각 나오는데.'],
      guest: '주민 등록부터 하고 와. 그다음에 가게 구경시켜 줄게.', busy: '워워, 천천히. 기어 너무 빨리 올렸다.',
      queue: '지금 다른 손님이랑 얘기 중이야. 조금만 기다려 줘! (대기 {n}번째)',
      resting: '잠깐 피트인 좀 할게. 이따 다시 와!', missed: '엔진 소리에 묻혔다. 다시 말해 줄래?', stuck: '어, 체인이 빠졌네. 조금 있다 다시 하자.',
    }),
  },
  {
    code: 'woojoo', name: '신우주', tag: '#4A8FC9', pitch: 0.5,
    home: 'gangseo.home', near: ['botanic', -80.6, -2.4],
    // 오버핏 맨투맨 · 조거(와이드) · 라이딩 백팩 · 곱슬머리
    look: human({ shirt: '#9ec5e8', pants: '#5a5f6a', hair: '#4a3426', skin: '#f6cba6', hairStyle: 'curly', shoe: '#e8e8e8' },
      { gender: 'm', top: 'sweat_henley_ivory', bottom: 'wide_pants_brown', bag: 'backpack_charcoal', shoes: 'shoes_sneaker_white', eyes: 'dreamy', mouth: 'small' }),
    ...ui({
      lines: ['음… 왔구나. 천천히 얘기해, 시간 많아.'],
      fallback: ['음… 지금은 생각이 천천히 와. 조금 있다 다시 얘기하자.', '음… 그건 잘 모르겠어. 식물이나 한강 얘기면 천천히 해 줄 수 있어.'],
      guest: '주민 등록부터 하고 와. 그다음에 같이 강 보러 가자.', busy: '음, 천천히… 나 따라가기 벅차.',
      queue: '지금 다른 친구랑 얘기 중이야. 조금만 기다려 줄래? (대기 {n}번째)',
      resting: '잠깐 멍 좀 때릴게. 이따 다시 와.', missed: '바람 소리에 놓쳤어. 다시 말해 줄래?', stuck: '어, 자전거 체인이… 조금 있다 다시 하자.',
    }),
  },
  {
    code: 'seoa', name: '윤서아', tag: '#5C6B8A', pitch: 1.05,
    home: 'yeouido.home', near: ['b63', -21.0, 27.2],
    // 셔츠 · 슬랙스 · 사원증 줄(넥타이 자리 대신 펜던트) · 묶은 머리
    look: human({ shirt: '#ffffff', pants: '#2a2a33', hair: '#2b1d14', skin: '#ffdcbf', hairStyle: 'ponytail', shoe: '#2b2b33' },
      { gender: 'f', top: 'shirt_white', bottom: 'slacks_black', neckAcc: 'necklace_gold_chain', shoes: 'shoes_brown_loafer', eyes: 'drowsy', mouth: 'small' }),
    ...ui({
      lines: ['말씀하십시오. 듣고 있습니다.'],
      fallback: ['확인했습니다. 지금은 정리가 안 돼서, 잠시 뒤에 이야기 나누겠습니다.', '그건 제가 잘 모르는 분야입니다. 여의도나 회사 얘기라면 자신 있습니다.'],
      guest: '주민 등록부터 하고 오십시오. 그다음에 얘기하겠습니다.', busy: '잠시만요, 하나씩 처리하겠습니다.',
      queue: '지금 다른 분 응대 중입니다. 잠시만 기다려 주십시오. (대기 {n}번째)',
      resting: '카페인 충전 좀 하고 오겠습니다. 이따 뵙겠습니다.', missed: '죄송합니다, 못 들었습니다. 다시 말씀해 주십시오.', stuck: '어, 사원증이 걸렸네요. 조금 있다 다시 하겠습니다.',
    }),
  },
  {
    code: 'jinuk', name: '하진욱', tag: '#2E9E6A', pitch: 0.65,
    home: 'gangnam.home', near: ['gangnamstn', 33.6, 44.6],
    // 심플한 테크웨어(지퍼 아우터) · 와이드 블랙 · 운동화 · 아주 짧은 머리
    look: human({ shirt: '#2f3542', pants: '#1f1f26', hair: '#1a1410', skin: '#f2c29b', hairStyle: 'buzz', shoe: '#ffffff' },
      { gender: 'm', top: 'tee_charcoal', outer: 'zipup_black_over', bottom: 'wide_jeans_black', shoes: 'shoes_sneaker_white', eyes: 'cool', mouth: 'small', brows: 'thick' }),
    ...ui({
      lines: ['좋습니다, 말씀하세요. 다 듣고 있어요.'],
      fallback: ['잠깐 숨 고를게요. 조금 있다 다시 얘기해요.', '음, 그건 제가 잘 모르는 얘기네요. 운동이나 루틴 얘기라면 자신 있어요.'],
      guest: '주민 등록부터 하고 와요. 그다음에 제대로 얘기합시다.', busy: '잠깐만요, 하나씩 처리할게요.',
      queue: '지금 다른 분이랑 얘기 중이에요. 조금만 기다려 줘요. (대기 {n}번째)',
      resting: '잠깐 휴식 루틴이에요. 이따 다시 와요.', missed: '방금 못 들었어요. 다시 말해 줄래요?', stuck: '어, 다리에 쥐가 났네요. 조금 있다 다시 해요.',
    }),
  },
  {
    // 권태풍 (ESTP, 설계 ai-npc-world S4): 그림 총 배틀 랭커 · 진욱과 같은 강남 오피스텔
    code: 'gunner', name: '권태풍', tag: '#E8662A', pitch: 0.6,
    home: 'gangnam.home', near: ['gangnamstn', 33.6, 44.6],
    // 형광 주황 포인트 트레이닝 · 거꾸로 쓴 모자 · 흰 운동화 · 구릿빛
    look: human({ shirt: '#1c1c22', pants: '#1c1c22', hair: '#141414', skin: '#c68a5e', hairStyle: 'short', shoe: '#ffffff' },
      { gender: 'm', top: 'tee_charcoal', outer: 'zipup_hotpink_half', bottom: 'wide_jeans_black', hat: 'cap_red', faceAcc: 'sunglasses_orange_mirror', shoes: 'shoes_sneaker_white', faceDeco: 'bandage_cheek', eyes: 'smug', mouth: 'smile', brows: 'thick' }),
    ...ui({
      lines: ['오 왔어? 한판 붙을래, 아니면 얘기할래?'],
      fallback: ['어, 잠깐 머리가 하얘졌다. 조금 있다 다시 말해 줘!', '그건 잘 모르겠는데? 배틀이나 운동 얘기면 자신 있어!'],
      guest: '주민 등록부터 하고 와! 그다음에 한판 하자.', busy: '워워, 천천히! 한 번에 하나씩!',
      queue: '지금 다른 사람이랑 얘기 중이야. 조금만 기다려! (대기 {n}번째)',
      resting: '잠깐 숨 좀 고르고 올게. 이따 봐!', missed: '어? 못 들었어. 한 번 더!', stuck: '어, 발이 꼬였다. 조금 있다 다시 하자!',
    }),
  },
  {
    // 나은재 (ENFJ, 설계 ai-npc-world S4): 오디션 준비하는 무명 배우 · 서아와 같은 여의도 원룸 건물
    code: 'actor', name: '나은재', tag: '#C2547A', pitch: 1.25,
    home: 'yeouido.home', near: ['b63', -21.0, 27.2],
    // 베이지 트렌치 느낌 재킷 · 흰 블라우스 · 진주 · 낮게 묶은 웨이브
    look: human({ shirt: '#ffffff', pants: '#3a3340', hair: '#5a3a24', skin: '#f6d8bf', hairStyle: 'long', shoe: '#a0805a' },
      { gender: 'f', top: 'blouse_babydoll_white', outer: 'jacket_beige_shirt', bottom: 'skirt_h_black', neckAcc: 'necklace_crystal_pendant', faceAcc: 'earring_silver_ring', shoes: 'shoes_bootie_beige', eyes: 'doe', mouth: 'smile' }),
    ...ui({
      lines: ['어서 와요! 오늘 얼굴 좋아 보이네요. 무슨 이야기 할까요?'],
      fallback: ['어, 대사가 날아갔어요. 조금 있다 다시 이야기해요!', '그건 제가 잘 모르는 이야기예요. 연기나 공연 이야기라면 자신 있어요.'],
      guest: '주민 등록부터 하고 와요. 그다음에 천천히 이야기해요.', busy: '잠깐만요, 하나씩 들을게요.',
      queue: '지금 다른 분이랑 이야기 중이에요. 조금만 기다려 줄래요? (대기 {n}번째)',
      resting: '대본 좀 보고 올게요. 이따 꼭 다시 와요!', missed: '미안해요, 못 들었어요. 한 번만 더 말해 줄래요?', stuck: '어, 구두 굽이 걸렸어요. 조금 있다 다시 해요.',
    }),
  },
];

export const SIX_CODES = SIX_NPCS.map((d) => d.code);

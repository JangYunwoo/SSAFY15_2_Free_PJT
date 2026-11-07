import { GU } from '../game/seoulData.js';

const HANGUL = /[가-힣]/;

const TITLE_OVERRIDES = Object.freeze({
  FRUIT_DELIVERY_001: 'Fruit Delivery',
  FRUIT_DELIVERY_002: 'A Bigger Fruit Delivery',
  DAILY_GWANGHWAMUN: 'Gwanghwamun Walk',
  DAILY_DDP: 'Find DDP',
  DAILY_NAMSAN: 'Namsan Night View',
  REPEAT_FRUIT: 'Fruit Collection',
});

const PLACE_OVERRIDES = Object.freeze({
  '농부의마켓': 'Farmers Market', '홍대 놀이터': 'Hongdae Park', '홍대 코인노래방': 'Hongdae Coin Karaoke',
  '서울시청': 'Seoul City Hall', '동대문디자인플라자': 'Dongdaemun Design Plaza', '남산서울타워': 'N Seoul Tower', '농장 빌딩': 'Farm Building',
  gyeongdong: 'Farmers Market', hongdaepark: 'Hongdae Park', karaoke: 'Hongdae Coin Karaoke',
  clawshop: 'Claw Machine Arcade', salon: 'Hongdae Hair Salon', boutique: 'Seongsu Clothing Store',
  ballpark: 'Jamsil Baseball Stadium', cityhall: 'Seoul City Hall', ddp: 'DDP', namsan: 'N Seoul Tower',
});

const WORDS = Object.freeze({
  NPC: 'Resident', DAILY: 'Daily', REPEAT: 'Repeat', QUEST: 'Quest', DELIVERY: 'Delivery', FRUIT: 'Fruit',
  MARKET: 'Market', FISH: 'Fish', FARM: 'Farm', GUIDE: 'Guide', NIGHT: 'Night', VIEW: 'View', WALK: 'Walk',
});

export const humanizeCode = (code, fallback = 'Content') => {
  const clean = String(code || '').replace(/[^A-Za-z0-9]+/g, ' ').trim();
  if (!clean) return fallback;
  return clean.split(/\s+/).filter((word) => !/^\d+$/.test(word)).map((word) => {
    const upper = word.toUpperCase();
    return WORDS[upper] || `${word[0].toUpperCase()}${word.slice(1).toLowerCase()}`;
  }).join(' ') || fallback;
};

export function englishContent(value, { language, code, fallback = 'Content', overrides } = {}) {
  if (language !== 'en' || typeof value !== 'string' || !HANGUL.test(value)) return value;
  return overrides?.[code] || humanizeCode(code, fallback);
}

export function localizeQuest(quest, language) {
  if (!quest || language !== 'en') return quest;
  const config = quest.objectiveConfig || {};
  const target = Number(config.targetCount) || (quest.checkpoints?.length ?? 0) || 1;
  const description = config.type === 'VISIT'
    ? `Visit ${target} marked ${target === 1 ? 'location' : 'locations'}, then return to the quest giver.`
    : `Collect ${target} required ${target === 1 ? 'item' : 'items'}, then return to the quest giver.`;
  return {
    ...quest,
    title: englishContent(quest.title, { language, code: quest.code, fallback: 'Quest', overrides: TITLE_OVERRIDES }),
    description: englishContent(quest.description, { language, code: `${quest.code}_DESCRIPTION`, fallback: description, overrides: { [`${quest.code}_DESCRIPTION`]: description } }),
    checkpoints: (quest.checkpoints || []).map((checkpoint, index) => ({
      ...checkpoint,
      label: englishContent(checkpoint.label, { language, code: checkpoint.code, fallback: `Destination ${index + 1}`, overrides: PLACE_OVERRIDES }),
    })),
  };
}

export function localizePlace(place, language) {
  if (!place || language !== 'en') return place;
  const nameCode = PLACE_OVERRIDES[place.name] ? place.name : place.id || place.code || place.name;
  const known = typeof place.name === 'string' && LANDMARK_NAMES[place.name.trim()];
  return {
    ...place,
    name: known || englishContent(place.name, { language, code: nameCode, fallback: 'Map location', overrides: PLACE_OVERRIDES }),
    cat: englishContent(place.cat, { language, fallback: 'Place' }),
  };
}

const ITEM_OVERRIDES = Object.freeze({
  LETTUCE: 'Lettuce', TOMATO: 'Tomato', STRAWBERRY: 'Strawberry',
  CROP_LETTUCE: 'Lettuce', CROP_TOMATO: 'Tomato', CROP_STRAWBERRY: 'Strawberry', CROP_GOLDEN_STRAWBERRY: 'Golden Strawberry',
  SEED_LETTUCE: 'Lettuce Seeds', SEED_TOMATO: 'Tomato Seeds', SEED_STRAWBERRY: 'Strawberry Seeds', FERTILIZER: 'Fertilizer', FLOWER_BOUQUET: 'Bouquet',
  gable: 'Gable House', round: 'Round Cottage', scallop: 'Scale-Roof House',
});

export function localizeItemName(name, code, language) {
  return englishContent(name, { language, code, fallback: 'Item', overrides: ITEM_OVERRIDES });
}

// 농부의마켓 부스 이름 · 고마움 한마디 (shared/marketBooths.json)
const BOOTH_NAMES = Object.freeze({ fruit: 'Fruit', vegetable: 'Vegetable', dry: 'Dried Fish', flower: 'Flower', ricecake: 'Rice Cake', sundry: 'Sundries' });
const BOOTH_THANKS = Object.freeze({
  fruit: 'Thanks for the sweet fruit! The customers will love it.',
  vegetable: 'So fresh! I\'ll put them on display right away.',
  dry: 'What a nice fish. I\'ll dry it well and sell it!',
  flower: 'I wrapped it nicely. Give it to a dear friend!',
});
export const localizeBoothName = (name, booth, language) => englishContent(name, { language, code: booth, fallback: 'Market', overrides: BOOTH_NAMES });
export const localizeBoothThanks = (line, booth, language) => englishContent(line, { language, code: booth, fallback: 'Thank you!', overrides: BOOTH_THANKS });

// 서울시청 민원실 지원금 (data/cityHallFunds.js) 이름 · 설명
const FUND_NAMES = Object.freeze({ SEOUL_ARRIVAL_BONUS: 'Seoul Settlement Grant', FARM_STARTER_FUND: 'Living Settlement Grant' });
const FUND_NOTES = Object.freeze({ SEOUL_ARRIVAL_BONUS: 'For residents who finished their first day on Seoul Island', FARM_STARTER_FUND: 'For a farm plot and seeds' });
export const localizeFundName = (name, code, language) => englishContent(name, { language, code, fallback: 'Settlement Grant', overrides: FUND_NAMES });
export const localizeFundNote = (note, code, language) => englishContent(note, { language, code, fallback: '', overrides: FUND_NOTES });

// 지하철 2호선 정류장 (data/tramStops.js) 이름 · 근처
const STATION_NAMES = Object.freeze({
  cityhall: 'City Hall', hongdae: 'Hongik Univ.', sindorim: 'Sindorim', sadang: 'Sadang', gangnam: 'Gangnam', jamsil: 'Jamsil', wangsimni: 'Wangsimni',
});
const STATION_NEAR = Object.freeze({
  cityhall: 'Deoksugung · Gwanghwamun', hongdae: 'Hongdae street · Yeonnam-dong', sindorim: 'Guro · Yeongdeungpo', sadang: 'Sadang crossing · Gwanaksan entrance',
  gangnam: 'Gangnam-daero · Teheran-ro', jamsil: 'Lotte World Tower · Seokchon Lake', wangsimni: 'Seongdong-gu Office · Seoul Forest',
});
export function localizeStation(stop, language) {
  if (!stop || language !== 'en') return stop;
  return {
    ...stop,
    name: englishContent(stop.name, { language, code: stop.id, fallback: 'Station', overrides: STATION_NAMES }),
    near: englishContent(stop.near, { language, code: stop.id, fallback: '', overrides: STATION_NEAR }),
  };
}

// 엘리베이터 층 메모 (farmTowerLayout.js · 주거 건물)
const FLOOR_NOTES = Object.freeze({ '🌱 내 텃밭': '🌱 My plot', '입구': 'Entrance', '내 집': 'My home', '옥상': 'Rooftop' });
export const localizeFloorNote = (note, language) => (language === 'en' && note && FLOOR_NOTES[note]) || englishContent(note, { language, fallback: '' });

// ---------- 고정 이름표: 명소 · 동네 · 상점 · 주민 (한국어 이름 → 영어) ----------
//  데이터 파일(landmarkSites · seoulData GU · interior SHOP_INFO · npcs · sixNpcs)은 그대로 두고, 화면에 보일 때만 바꾼다

const LANDMARK_NAMES = Object.freeze({
  '경복궁 근정전': 'Gyeongbokgung Geunjeongjeon', '광화문광장': 'Gwanghwamun Square', '청계광장': 'Cheonggye Plaza', 'N서울타워': 'N Seoul Tower',
  '남산 카페': 'Namsan Cafe', '이태원': 'Itaewon', '서울숲': 'Seoul Forest', '성수동 카페거리': 'Seongsu Cafe Street', '어린이대공원': 'Children’s Grand Park',
  '중랑 장미공원': 'Jungnang Rose Park', '서울창포원': 'Seoul Iris Garden', '도봉운전면허시험장': 'Dobong Driving Test Center', '운전면허시험장': 'Driving Test Center',
  '서울월드컵경기장': 'Seoul World Cup Stadium', '서울식물원': 'Seoul Botanic Park', '김포공항 국내선': 'Gimpo Airport (Domestic)', '목동': 'Mok-dong',
  '고척스카이돔': 'Gocheok Sky Dome', '가산디지털단지': 'Gasan Digital Complex', '국회의사당': 'National Assembly', '63빌딩': '63 Building',
  '노량진수산시장': 'Noryangjin Fish Market', '노량진 수산시장': 'Noryangjin Fish Market', '예술의전당': 'Seoul Arts Center', '코엑스': 'COEX', '봉은사': 'Bongeunsa Temple',
  '강남역': 'Gangnam Station', '잠실야구장': 'Jamsil Baseball Stadium', '롯데월드': 'Lotte World', '석촌호수': 'Seokchon Lake', '암사동 유적': 'Amsa-dong Prehistoric Site',
  '노들섬': 'Nodeul Island', '세빛섬': 'Sebitseom', '압구정 로데오 (압구정 성형외과)': 'Apgujeong Rodeo (Beauty Clinic)', '성수동 (성수 옷가게)': 'Seongsu-dong (Clothing Store)',
  '홍대 (홍대 미용실)': 'Hongdae (Hair Salon)', '홍대 (홍대 인형뽑기)': 'Hongdae (Claw Machine)', '학동 가구거리 (논현 가구점)': 'Hakdong Furniture Street (Nonhyeon Furniture)',
  '서울아레나 건설 현장': 'Seoul Arena Construction Site', '동글서울 은행': 'Donggle Seoul Bank', '부릉부릉 자동차 매장': 'Vroom Vroom Car Dealer', '논현 홈데코': 'Nonhyeon Home Decor',
  '강원 아일랜드': 'Gangwon Island', '농장섬': 'Farm Island', '크림슨 카지노': 'Crimson Casino', '여의도': 'Yeouido', '한강': 'Han River', '서울섬': 'Seoul Island', '동글서울': 'Donggle Seoul',
  '성수 옷가게': 'Seongsu Clothing Store', '뷰티 성형외과': 'Beauty Clinic', '홍대 미용실': 'Hongdae Hair Salon', '논현 가구점': 'Nonhyeon Furniture', '동글서울 부동산': 'Donggle Seoul Realty',
  '농장 빌딩': 'Farm Building', '레이싱 센터': 'Racing Center', '여의도 한강공원': 'Yeouido Hangang Park', '광장 안내소': 'Plaza Info Desk',
});
const DISTRICT_NAMES = Object.freeze(Object.fromEntries(GU.map((gu) => [gu.name, gu.eng])));
const NPC_NAMES = Object.freeze({
  '오복순': 'Oh Bok-sun', '마도윤': 'Ma Do-yun', '고판석': 'Go Pan-seok', '솜이': 'Somi', '모카': 'Mocha', '골키': 'Golki', '곰돌': 'Gomdol', '서하늘': 'Seo Ha-neul',
  '강민': 'Kang Min', '사육사 누리': 'Keeper Nuri', '부릉': 'Vroom', '레미': 'Remi', '안내원 별이': 'Guide Byeol', '라온': 'Raon', '기장 하늘': 'Captain Haneul',
  '찰칵': 'Snap', '도태훈': 'Do Tae-hun', '홈런': 'Homerun', '마에스트로 양': 'Maestro Yang', '연습생 유나': 'Trainee Yuna', '공장장 철이': 'Foreman Cheol',
  '한새봄': 'Han Sae-bom', '계단왕 두식': 'Stair King Du-sik', '민서현': 'Min Seo-hyun', '한유진': 'Han Yu-jin', '강도현': 'Kang Do-hyun', '신우주': 'Shin Woo-joo',
  '윤서아': 'Yoon Seo-a', '하진욱': 'Ha Jin-uk', '권태풍': 'Kwon Tae-pung', '나은재': 'Na Eun-jae', '세련': 'Seryeon', '닥터 하트': 'Dr. Heart', '가위손 미미': 'Scissorhands Mimi',
  '목수 곰돌이': 'Carpenter Bear', '페인트공 코코': 'Painter Coco', '부릉 사장': 'Boss Vroom', '복덕방 너구리': 'Realtor Raccoon', '창구 직원 금비': 'Teller Geumbi',
  '김싸피': 'Kim SSAFY', '냥시장': 'Mayor Nyang', '청과상 보리': 'Grocer Bori', '농부 보리': 'Farmer Bori', '해치 안내원': 'Haechi Guide', '한강 지킴이 물결': 'River Keeper Mulgyeol',
});

const lookup = (table, value, language, fallback) => {
  if (language !== 'en' || typeof value !== 'string' || !HANGUL.test(value)) return value;
  return table[value.trim()] || englishContent(value, { language, fallback });
};
/** 명소 · 섬 · 상점 자리 이름 (HUD 위치 카드 · 지도 핀 · 안내) */
export const localizeLandmark = (name, language) => lookup(LANDMARK_NAMES, name, language, 'Landmark');
/** 동네 이름: 명소 이름이면 그 영어, 아니면 25개 구 영문 (hud.zone) */
export const localizeZone = (name, language) => (language === 'en' && typeof name === 'string' && DISTRICT_NAMES[name]) || localizeLandmark(name, language);
/** 주민 · 가게 주인 · 안내 캐릭터 이름 (대화창 · 주민 목록 · 퀘스트) */
export const localizeNpcName = (name, language) => lookup(NPC_NAMES, name, language, 'Resident');
/** 상점 안 제목 (interior SHOP_INFO.title · ui.place) */
export const localizeShopTitle = (title, language) => localizeLandmark(title, language);

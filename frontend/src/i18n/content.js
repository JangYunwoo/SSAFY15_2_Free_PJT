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
  return {
    ...place,
    name: englishContent(place.name, { language, code: nameCode, fallback: 'Map location', overrides: PLACE_OVERRIDES }),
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

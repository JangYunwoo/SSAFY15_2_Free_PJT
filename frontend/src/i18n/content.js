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
  '서울시청': 'Seoul City Hall', '동대문디자인플라자': 'Dongdaemun Design Plaza', '남산서울타워': 'N Seoul Tower',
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

export function localizeItemName(name, code, language) {
  return englishContent(name, { language, code, fallback: 'Item' });
}

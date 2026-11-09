import catalog from '../../../shared/customization.json' with { type: 'json' };
export const CUSTOM_ITEMS = Object.fromEntries(catalog.items.map((item) => [item.id, item]));
export const customItems = (kind) => catalog.items.filter((item) => item.kind === kind);
export const slotItems = (slot) => catalog.items.filter((item) => item.slot === slot);
// 성별 옷 (gender: 'm' | 'f'): 그 성별 캐릭터만 사고 입음 (서버 CustomizationService 와 같은 규칙) · 없으면 누구나
export const wearableBy = (item, gender) => !item?.gender || item.gender === gender;
// 상점 · 피팅룸 · 옷장 칸: 부위 칸 + 수영복 칸 (category 'swim' · 원래 부위 칸에서는 빼고 따로 보여 줌)
//  여자 수영복 = 크롭 원피스 (한벌옷 부위) · 남자 수영복 = 수영 반바지 (하의 부위) → 수영복 칸에서 벗기는 내 성별 수영복 부위
export const SWIM_TAB = 'swim';
export const isSwim = (id) => CUSTOM_ITEMS[id]?.category === 'swim';
export const tabSlot = (tab, gender) => (tab === SWIM_TAB ? (gender === 'f' ? 'onepiece' : 'bottom') : tab);
export const tabItems = (tab, gender) => (tab === SWIM_TAB ? catalog.items.filter((item) => item.category === 'swim') : slotItems(tab).filter((item) => item.category !== 'swim'))
  .filter((item) => gender === undefined || wearableBy(item, gender));
// 🏊 수영장: 수영복(한벌옷 크롭 수영복 · 수영 반바지)을 입고 있어야 물에 들어감 · 수영복은 평소에도 입고 다님
export const swimReady = (look) => isSwim(look?.onepiece) || (isSwim(look?.bottom) && !(look?.onepiece && look.onepiece !== 'none'));
// 갈아입을 수영복 고르기: 고른 수영복(마지막에 사거나 입은 것)을 가졌고 내 성별이면 그것 · 아니면 가진 수영복 중 목록 뒤쪽(새로 나온 것)
export function pickSwimsuit(inventory, gender, preferred) {
  const own = (id) => (inventory?.[id] || 0) > 0 && wearableBy(CUSTOM_ITEMS[id], gender) && isSwim(id);
  if (preferred && own(preferred)) return preferred;
  return [...catalog.items].reverse().find((item) => own(item.id))?.id || null;
}
// 수영복으로 갈아입기 전 옷 (나중에 되돌릴 부위만): 크롭 수영복 = 상의 · 하의 · 한벌옷 / 수영 반바지 = 하의 · 한벌옷
export const swimBackOf = (look, swimId) => {
  const slots = CUSTOM_ITEMS[swimId]?.slot === 'onepiece' ? ['top', 'bottom', 'onepiece'] : ['bottom', 'onepiece'];
  return Object.fromEntries(slots.map((slot) => [slot, look?.[slot] || BARE[slot]]));
};
// 되돌리는 순서 (서버에 한 부위씩 입힘): 한벌옷이 있었으면 한벌옷 하나 · 아니면 상의 → 하의 (수영복을 벗기며 생긴 기본 옷 자리까지)
export const swimRestoreSteps = (back) => (back.onepiece && back.onepiece !== BARE.onepiece
  ? [['onepiece', back.onepiece]]
  : ['top', 'bottom'].filter((slot) => slot in back).map((slot) => [slot, back[slot]]));
// 옷 부위 (상점 · 옷장 탭 순서) · 다른 부위끼리는 같이 입고 같은 부위는 갈아입음
//  겹치는 순서 (안 → 밖): 몸 → 하의 → 벨트 → 상의 → 목 소품 → 멜빵 가슴판 · 끈 → 니트/스웨터 → 아우터 → 등 소품 · 가방 / 다리: 몸 → 스타킹 → 양말 → 하의 → 신발
//  니트 속 셔츠는 깃 · 소맷단 · 밑단이 니트 밖으로, 넥타이는 니트 속 (V넥 사이로 매듭만) · 상의가 아우터보다 길면 밑단이 아우터 아래로
//  한벌옷은 상의 · 하의 자리를 한꺼번에 차지 · 전신 코스튬(costume) 은 아우터 · 모자 · 양말 · 신발 자리까지
//  벨트는 하의 허리에 차고 상의 밑단 속 (크롭 · 짧은 상의면 보임) · 한벌옷 · 코스튬 · 청멜빵을 입으면 장착은 그대로 두고 그리지만 않음
//  모자 부위 머리띠는 머리카락을 누르지 않고 위에 얹음 · 신발 부위 롱부츠는 종아리까지 (양말 끝이 부츠 위로 · 긴바지는 부츠를 덮음)
export const WEAR_SLOTS = [
  ['top', '상의'], ['bottom', '하의'], ['belt', '벨트'], ['onepiece', '한벌옷'], ['knit', '니트/스웨터'], ['outer', '아우터'], ['stocking', '스타킹'], ['socks', '양말'], ['shoes', '신발'],
  ['hat', '모자'], ['faceAcc', '얼굴 소품'], ['faceDeco', '얼굴 꾸밈'], ['neckAcc', '목 소품'], ['bag', '가방'], ['backAcc', '등 소품'], ['handAcc', '손 소품'],
];
export const SHOP_TABS = WEAR_SLOTS.flatMap((tab) => (tab[0] === 'onepiece' ? [tab, [SWIM_TAB, '수영복']] : [tab]));
export const EQUIPMENT = [...WEAR_SLOTS, ['hairItem', '헤어'], ['browItem', '눈썹'], ['eyeItem', '눈'], ['noseItem', '코'], ['mouthItem', '입'], ['cheekItem', '볼']];
// 아이콘을 아직 못 찍었을 때 (또는 WebGL 이 없을 때) 부위 이모지 (상점 · 피팅룸 · 옷장 카드)
export const SLOT_ICON = { top: '👕', bottom: '👖', belt: '🎗️', onepiece: '👗', swim: '👙', knit: '🧶', outer: '🧥', stocking: '🧦', socks: '🧦', shoes: '👞', bag: '👜', neckAcc: '📿', hat: '🧢', faceAcc: '👓', faceDeco: '🩹', backAcc: '🎒', handAcc: '🧸', hairItem: '✂️', browItem: '〰️', eyeItem: '👀', noseItem: '👃', mouthItem: '👄', cheekItem: '😊', furniture: '🪑' };
// 벗으면 돌아가는 값 (상의 = 기본 티셔츠 · 하의 = 기본 청바지 · 나머지는 안 입음)
// 상점 아이콘에서 그 아이템이 다 보이게 같이 입힐 옷: 벨트는 크롭 상의 아래로만 보이고, 롱부츠는 긴바지를 입으면 목이 바지 속
export const iconBase = (item) => (item.slot === 'belt' ? { top: 'crop_tee_white' } : item.style === 'longboots' ? { bottom: 'shorts_denim_dark' } : {});
export const BARE = { top: 'tee', bottom: 'pants', belt: 'none', onepiece: 'none', knit: 'none', outer: 'none', stocking: 'none', socks: 'none', shoes: 'none', bag: 'none', neckAcc: 'none', hat: 'none', faceAcc: 'none', faceDeco: 'none', backAcc: 'none', handAcc: 'none', hairItem: 'none', browItem: 'none', eyeItem: 'none', noseItem: 'none', mouthItem: 'none', cheekItem: 'none' };
// 한 부위를 입을 때 같이 바뀌는 것 (서버 CustomizationService.exclusive 와 같은 규칙)
//  한벌옷을 입으면 상의 · 하의를 벗고, 상의나 하의를 입으면 한벌옷을 벗음 (기본 옷으로 벗을 때는 그 부위만)
//  전신 코스튬을 입으면 니트 · 아우터 · 모자 · 양말 · 신발도 벗고, 그중 하나를 입으면 입고 있던 코스튬(look.onepiece)을 벗음
export const COSTUME_CLEARS = ['top', 'bottom', 'knit', 'outer', 'hat', 'socks', 'shoes'];
export const isCostume = (id) => !!CUSTOM_ITEMS[id]?.costume;
export function wearPatch(slot, id, look = null) {
  const patch = { [slot]: id, ...CUSTOM_ITEMS[id]?.patch };
  if (id === BARE[slot]) return patch;
  if (slot === 'onepiece') {
    Object.assign(patch, { top: BARE.top, bottom: BARE.bottom });
    if (isCostume(id)) for (const s of COSTUME_CLEARS) patch[s] = BARE[s];
  } else if (slot === 'top' || slot === 'bottom') patch.onepiece = BARE.onepiece;
  else if (COSTUME_CLEARS.includes(slot) && isCostume(look?.onepiece)) patch.onepiece = BARE.onepiece;
  return patch;
}
// 👗 피팅룸: 입어 본 아이템 id 목록(입어 본 순서) → 착장 { 부위: id } · 같은 부위는 나중 것 · 한벌옷 ↔ 상의/하의로 벗겨진 부위는 기본 옷 값
//  (목록에서 하나를 빼고 다시 계산하면 그 옷 때문에 벗겨졌던 부위가 되돌아옴 · 서버 checkout 에 그대로 보냄)
//  base: 들어오기 전 착장 (입고 있던 코스튬을 다른 옷으로 벗길 때)
export const fittingOutfit = (tried, base = {}) => tried.reduce((fit, id) => ({ ...fit, ...wearPatch(CUSTOM_ITEMS[id].slot, id, { ...base, ...fit }) }), {});
// 👗 피팅룸 속옷 차림 (미리보기 전용 · 상점 · 서버에 없음): 입던 옷에 가려 새 옷이 안 보이지 않게 바탕을 속옷으로
//  여자 = 브라탑 + 짧은 반바지 · 남자 = 짧은 반바지만 (맨 상체) · 머리 · 얼굴은 그대로, 나머지 옷 부위는 비움
export const UNDERWEAR = {
  underwear_bratop: { id: 'underwear_bratop', kind: 'top', slot: 'top', style: 'bratop', colors: ['#3b3f4c', '#2a2d37'] },
  underwear_bare: { id: 'underwear_bare', kind: 'top', slot: 'top', style: 'bare', colors: ['#ffffff'] },
  underwear_shorts: { id: 'underwear_shorts', kind: 'bottom', slot: 'bottom', style: 'shorts', colors: ['#3b3f4c'] },
};
export const underwearBase = (gender) => ({ ...Object.fromEntries(WEAR_SLOTS.map(([slot]) => [slot, 'none'])),
  top: gender === 'f' ? 'underwear_bratop' : 'underwear_bare', bottom: 'underwear_shorts' });
//  미리보기 착장: 속옷 바탕 위에 입어 본 옷 · 한벌옷을 벗기며 생긴 기본 티 · 청바지 자리도 속옷으로 (기본 옷은 상점에서 못 입어 봄)
export const underwearPreview = (outfit, gender) => {
  const base = underwearBase(gender), look = { ...base, ...outfit };
  if (look.top === BARE.top) look.top = base.top;
  if (look.bottom === BARE.bottom) look.bottom = base.bottom;
  return look;
};
// 성형외과 부위 (상점 · 옷장 얼굴 칸 순서): [장착 부위, 생김새 키, 이름] · 아이템 patch 가 생김새 키 하나를 덮음
export const CLINIC_PARTS = [['browItem', 'brows', '눈썹'], ['eyeItem', 'eyes', '눈'], ['noseItem', 'nose', '코'], ['mouthItem', 'mouth', '입'], ['cheekItem', 'cheek', '볼']];
export const clinicItem = (key, value) => catalog.items.find((item) => item.kind === 'face' && item.patch?.[key] === value);

const normalize = (value) => String(value ?? '').normalize('NFKC').replace(/\s/g, '').toLowerCase();
const PLACE_ALIASES = {
  '동대문디자인플라자': ['DDP', '디디피', 'Dongdaemun Design Plaza'],
  '농부의마켓': ['Farmers Market'], '홍대 놀이터': ['Hongdae Park'], '홍대 코인노래방': ['Hongdae Coin Karaoke'],
  '서울시청': ['Seoul City Hall'], '남산서울타워': ['N Seoul Tower'],
};

export function mapPlaces(world) {
  const places = [];
  const add = (cat, name, x, z, extra = {}) => {
    if (name && Number.isFinite(x) && Number.isFinite(z)) places.push({
      id: `${cat}:${name}:${x}:${z}`, cat, name, x, z, aliases: PLACE_ALIASES[name] || [], ...extra,
    });
  };
  for (const p of world.landmarkPins || []) add('명소', p.name, p.x, p.z, p.id?.startsWith('property-') ? {parcelCode:p.id.slice(9)} : p.id?.startsWith('residence-') ? {buildingCode:p.id.slice(10)} : {});
  for (const p of world.interactables || []) {
    if (p.kind === 'minigame') add('미니게임', p.title || p.label, p.x, p.z);
    if (p.kind === 'coop') add('미니게임', p.title || p.label, p.x, p.z);
    if (p.kind === 'shop' && p.mapSearch !== false) add('상점', p.label.replace(/ 들어가기$/, ''), p.x, p.z);
  }
  for (const p of world.stations || []) add('지하철', `${p.name}역`, p.x, p.z);
  for (const p of world.piers || []) add('선착장', `${p.name} 선착장`, p.x, p.z);
  for (const p of world.guLabels || []) add('지역', p.name, p.x, p.z);
  return [...new Map(places.map((p) => [p.id, p])).values()];
}

export function searchMapPlaces(places, query) {
  const terms = String(query ?? '').trim().split(/[\s,，]+/).map(normalize).filter(Boolean);
  if (!terms.length) return [];
  return places.filter((p) => terms.every((term) => normalize(`${p.name}${p.cat}${(p.aliases || []).join(' ')}`).includes(term)))
    .sort((a, b) => Number(normalize(b.name) === normalize(query)) - Number(normalize(a.name) === normalize(query))
      || a.name.localeCompare(b.name, 'ko'));
}

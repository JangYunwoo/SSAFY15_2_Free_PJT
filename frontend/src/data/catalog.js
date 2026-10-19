// 상점 목록: 저장소 맨 위 shared/items.json (백엔드와 같은 파일)
import CATALOG from '../../../shared/items.json' with { type: 'json' };

export default CATALOG;
export const ITEMS = Object.fromEntries(CATALOG.items.map((it) => [it.id, it]));
export const itemsOf = (kind) => CATALOG.items.filter((it) => it.kind === kind);
export const sellPrice = (it) => Math.floor(it.price * CATALOG.sellRate);
export const isFree = (id) => CATALOG.free.includes(id);
export const SERVICES = CATALOG.services;
export const FACES = CATALOG.faces;
export const HAIR_STYLES = CATALOG.hairStyles;

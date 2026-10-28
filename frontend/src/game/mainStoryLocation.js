import { nearLandmark } from './seoulMap.js';

const [x, z] = nearLandmark('gangnamstn', 27.8, 51.0);

export const GANGNAM_KIMSSAFY = Object.freeze({ x, z, name: '강남의 김싸피' });

export function gangnamStationDestination(places) {
  return places.find((place) => place.cat === '지하철' && place.name === '강남역') ?? null;
}

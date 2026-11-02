// 논현 가구 그림 모음: id → (g, S) 로 1024×1024 캔버스에 그림 (파일 이름은 shared/items.json png)
import { STORAGE_PAINTERS } from './storage.js';
import { SEATING_PAINTERS } from './seating.js';
import { LIVING_PAINTERS } from './living.js';
import { PLANT_PAINTERS } from './plants.js';
import { PROP_PAINTERS } from './props.js';
import { DECOR_PAINTERS } from './decor.js';

export const PAINTERS = { ...STORAGE_PAINTERS, ...SEATING_PAINTERS, ...LIVING_PAINTERS, ...PLANT_PAINTERS, ...PROP_PAINTERS, ...DECOR_PAINTERS };

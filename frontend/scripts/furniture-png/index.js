// 논현 가구 그림 모음 (1차 25종 · 2차 40종): id → (g, S) 로 1024×1024 캔버스에 그림 (파일 이름은 shared/items.json png)
import { STORAGE_PAINTERS } from './storage.js';
import { SEATING_PAINTERS } from './seating.js';
import { LIVING_PAINTERS } from './living.js';
import { PLANT_PAINTERS } from './plants.js';
import { PROP_PAINTERS } from './props.js';
import { LIGHT_PAINTERS } from './lights.js';
import { GREENERY_PAINTERS } from './greenery.js';
import { BATH_PAINTERS } from './bath.js';
import { KITCHEN_PAINTERS } from './kitchen.js';
import { WOOD_LOUNGE_PAINTERS } from './woodLounge.js';
import { SOFT_LOUNGE_PAINTERS } from './softLounge.js';
import { CURIO_PAINTERS } from './curios.js';

export const PAINTERS = { ...STORAGE_PAINTERS, ...SEATING_PAINTERS, ...LIVING_PAINTERS, ...PLANT_PAINTERS, ...PROP_PAINTERS, ...LIGHT_PAINTERS, ...GREENERY_PAINTERS, ...BATH_PAINTERS, ...KITCHEN_PAINTERS, ...WOOD_LOUNGE_PAINTERS, ...SOFT_LOUNGE_PAINTERS, ...CURIO_PAINTERS };

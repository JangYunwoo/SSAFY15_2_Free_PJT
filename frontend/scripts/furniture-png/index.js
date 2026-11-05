// 논현 가구 그림 모음 (1차 25종 · 2차 40종 · 3차 29종 · 4차 23종 · 5차 33종): id → (g, S) 로 1024×1024 캔버스에 그림 (파일 이름은 shared/items.json png)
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
import { LIVING_ROOM_PAINTERS } from './livingRoom.js';
import { LIVING_SMALL_PAINTERS } from './livingSmall.js';
import { PINK_KITCHEN_PAINTERS } from './pinkKitchen.js';
import { KITCHEN_SMALL_PAINTERS } from './kitchenSmall.js';
import { DECOR_PAINTERS } from './decor.js';
import { BEDROOM_PAINTERS } from './bedroom.js';
import { BEDROOM_SMALL_PAINTERS } from './bedroomSmall.js';
import { COZY_CURIO_PAINTERS } from './cozyCurios.js';
import { COZY_NOOK_PAINTERS } from './cozyNook.js';
import { LIVING_SOFA_PAINTERS } from './livingSofa.js';
import { HEARTH_PAINTERS } from './hearth.js';
import { WHITE_DINING_PAINTERS } from './whiteDining.js';
import { HANGING_DECOR_PAINTERS } from './hangingDecor.js';
import { WALL_DECOR_PAINTERS } from './wallDecor.js';

export const PAINTERS = { ...STORAGE_PAINTERS, ...SEATING_PAINTERS, ...LIVING_PAINTERS, ...PLANT_PAINTERS, ...PROP_PAINTERS, ...LIGHT_PAINTERS, ...GREENERY_PAINTERS, ...BATH_PAINTERS, ...KITCHEN_PAINTERS, ...WOOD_LOUNGE_PAINTERS, ...SOFT_LOUNGE_PAINTERS, ...CURIO_PAINTERS, ...LIVING_ROOM_PAINTERS, ...LIVING_SMALL_PAINTERS, ...PINK_KITCHEN_PAINTERS, ...KITCHEN_SMALL_PAINTERS, ...DECOR_PAINTERS, ...BEDROOM_PAINTERS, ...BEDROOM_SMALL_PAINTERS, ...COZY_CURIO_PAINTERS, ...COZY_NOOK_PAINTERS, ...LIVING_SOFA_PAINTERS, ...HEARTH_PAINTERS, ...WHITE_DINING_PAINTERS, ...HANGING_DECOR_PAINTERS, ...WALL_DECOR_PAINTERS };

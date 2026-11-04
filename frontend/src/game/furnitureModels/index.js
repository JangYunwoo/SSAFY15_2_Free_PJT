// 논현 가구점 가구 모형 모음 (1차 25종 · 2차 40종 · 3차 29종 · 4차 23종 · 5차 33종 · 창문 · 러그는 decor.js — 그림 PNG 를 판에 붙임): style → (g, item) 로 g 에 모형을 붙임 (shared/items.json style)
import { STORAGE_MODELS } from './storage.js';
import { SEATING_MODELS } from './seating.js';
import { LIVING_MODELS } from './living.js';
import { PLANT_MODELS } from './plants.js';
import { PROP_MODELS } from './props.js';
import { LIGHT_MODELS } from './lights.js';
import { GREENERY_MODELS } from './greenery.js';
import { BATH_MODELS } from './bath.js';
import { KITCHEN_MODELS } from './kitchen.js';
import { WOOD_LOUNGE_MODELS } from './woodLounge.js';
import { SOFT_LOUNGE_MODELS } from './softLounge.js';
import { CURIO_MODELS } from './curios.js';
import { LIVING_ROOM_MODELS } from './livingRoom.js';
import { LIVING_SMALL_MODELS } from './livingSmall.js';
import { PINK_KITCHEN_MODELS } from './pinkKitchen.js';
import { KITCHEN_SMALL_MODELS } from './kitchenSmall.js';
import { DECOR_MODELS } from './decor.js';
import { BEDROOM_MODELS } from './bedroom.js';
import { BEDROOM_SMALL_MODELS } from './bedroomSmall.js';
import { COZY_CURIO_MODELS } from './cozyCurios.js';
import { COZY_NOOK_MODELS } from './cozyNook.js';
import { LIVING_SOFA_MODELS } from './livingSofa.js';
import { HEARTH_MODELS } from './hearth.js';
import { WHITE_DINING_MODELS } from './whiteDining.js';
import { HANGING_DECOR_MODELS } from './hangingDecor.js';
import { WALL_DECOR_MODELS } from './wallDecor.js';

export const FURNITURE_MODELS = { ...STORAGE_MODELS, ...SEATING_MODELS, ...LIVING_MODELS, ...PLANT_MODELS, ...PROP_MODELS, ...LIGHT_MODELS, ...GREENERY_MODELS, ...BATH_MODELS, ...KITCHEN_MODELS, ...WOOD_LOUNGE_MODELS, ...SOFT_LOUNGE_MODELS, ...CURIO_MODELS, ...LIVING_ROOM_MODELS, ...LIVING_SMALL_MODELS, ...PINK_KITCHEN_MODELS, ...KITCHEN_SMALL_MODELS, ...DECOR_MODELS, ...BEDROOM_MODELS, ...BEDROOM_SMALL_MODELS, ...COZY_CURIO_MODELS, ...COZY_NOOK_MODELS, ...LIVING_SOFA_MODELS, ...HEARTH_MODELS, ...WHITE_DINING_MODELS, ...HANGING_DECOR_MODELS, ...WALL_DECOR_MODELS };

// 논현 가구점 가구 모형 모음 (창문 · 러그는 decor.js — 그림 PNG 를 판에 붙임): style → (g, item) 로 g 에 모형을 붙임 (shared/items.json style)
import { STORAGE_MODELS } from './storage.js';
import { SEATING_MODELS } from './seating.js';
import { LIVING_MODELS } from './living.js';
import { PLANT_MODELS } from './plants.js';
import { PROP_MODELS } from './props.js';
import { DECOR_MODELS } from './decor.js';

export const FURNITURE_MODELS = { ...STORAGE_MODELS, ...SEATING_MODELS, ...LIVING_MODELS, ...PLANT_MODELS, ...PROP_MODELS, ...DECOR_MODELS };

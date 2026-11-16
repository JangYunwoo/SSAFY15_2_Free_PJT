// 매장 라인업(src/game/carLineup.js) → vehicle_models INSERT 문 (마이그레이션에 붙여 넣는다)
//  node scripts/car-lineup-sql.mjs [첫 번호=0] [끝 번호=전부] [시작 정렬값=100]
//  성능은 같은 차종 · 등급의 기존 모델(V41)과 같은 튜닝 · 겉모습은 등급 기본 + realModel(=모델 코드) + category
import { CAR_LINEUP } from '../src/game/carLineup.js';

export const TUNING = {
  COMMON: { KEI: {}, SEDAN: {}, SUV: {}, SPORTS: {} },
  PREMIUM: { KEI: { accel: 4, steer: 2 }, SEDAN: { speed: 4, brake: 2 }, SUV: { speed: 4, brake: 2 }, SPORTS: { speed: 4, accel: 2 } },
};
export const GRADE_LOOK = {
  COMMON: { hubCapColor: '#e6e6e6', hubShapes: ['disc'], lightShapes: ['round'], parts: [], maxExtraMeshes: 2 },
  PREMIUM: { hubCapColor: '#9fd3ff', hubShapes: ['disc', 'spoke5'], lightShapes: ['round', 'square'], parts: [], maxExtraMeshes: 2 },
};
const sql = (s) => `'${String(s).replace(/'/g, "''")}'`;

export function lineupRows(cars, sortFrom) {
  return cars.map((c, i) => {
    const appearance = { ...GRADE_LOOK[c.grade], realModel: c.key, category: c.category };
    return ` (${sql(c.key)}, ${sql(c.bodyClass)}, ${sql(c.grade)}, ${sql(c.name)}, ${sql(JSON.stringify(TUNING[c.grade][c.bodyClass]))}, ${sql(JSON.stringify(appearance))}, FALSE, ${sortFrom + i})`;
  });
}

if (process.argv[1]?.endsWith('car-lineup-sql.mjs')) {
  const [from = 0, to = CAR_LINEUP.length, sortFrom = 100] = process.argv.slice(2).map(Number);
  const rows = lineupRows(CAR_LINEUP.slice(from, to), sortFrom);
  console.log('INSERT INTO vehicle_models (model_code, body_class, grade_code, display_name, tuning_config, appearance_config, starter, sort_order) VALUES');
  console.log(`${rows.join(',\n')}\nON CONFLICT (model_code) DO NOTHING;`);
}

// 그린 보트 저장 본문 (서버 DrawnVehicleService.Body · vehicleType 'BOAT'). 그림 → mesh · look 은 자동차와 같은 변환
import { canonicalLook } from './drawing3d/look.js';
import { toMeshDoc } from './drawing3d/meshDoc.js';

/** 보트 저장 본문 (서버 DrawnVehicleService.Body) */
export function boatBody(model, name) {
  return { name: (name || '').trim() || '내 보트', vehicleType: 'BOAT', mesh: toMeshDoc(model), look: canonicalLook(model.look) };
}

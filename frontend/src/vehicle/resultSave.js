// 생성 결과 저장 (+ 저장 전 편집, 1116 기능 2) 하나만: 결과 화면(GaragePanel)과 내 차 목록(GarageVehicleList)이 같이 씀.
// 작업 하나는 한 번만 차로 저장하고, 편집이 실패하면 편집만 다시 저장한다 (game/resultEdit.js)
import { saveJob } from '../api/generationApi.js';
import { getVehicleSeat, saveAppearance, saveVehicleSeat } from '../api/vehicleApi.js';
import { createResultSave } from '../game/resultEdit.js';

export const resultSave = createResultSave({ saveJob, saveAppearance, getSeat: getVehicleSeat, saveSeat: saveVehicleSeat });

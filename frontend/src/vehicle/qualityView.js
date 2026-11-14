const CODES = Object.freeze({
  VERY_THIN_BOUNDS: '차체의 한 치수가 최대 치수의 1/10보다 작습니다. 의도한 얇은 모양인지 직접 확인하세요. 자유로운 모양의 저장·탑승은 차단하지 않습니다.',
  SEAT_FAR_FROM_BOUNDS: '엉덩이 기준점이 차체 범위에서 크게 떨어져 있습니다. 의도한 위치인지 확인하세요. 저장은 가능합니다.',
  INVALID_SEAT_METADATA: '저장된 좌석 설정을 해석하지 못했습니다. 기존 자동 착석 처리는 유지됩니다.',
  AUTOMATIC_SEAT: '기존 자동 착석을 사용하므로 수동 좌석 범위 경고는 적용하지 않습니다.',
  LEGACY_POLICY: 'LEGACY 차량에는 새 형태 경고를 적용하지 않습니다.',
  REQUIRED_VALIDATION_FAILED: '기존 필수 기술 검사가 실패해 새 경고 검사는 수행하지 않았습니다.',
  VISUAL_EDITS_NOT_INSPECTED: '수정된 색·바퀴 크기·부품 표시를 새로 측정한 결과가 없습니다. 생성 당시 원본 검사를 수정본의 검사로 보지 않습니다.',
  ORIGINAL_VISUAL: '원본 외형입니다. 차체 기술 검사와 형태 경고는 생성 당시 원본 파일 기준입니다.',
  INVALID_EDIT_METADATA: '저장된 외형 검사 대상을 확인하지 못했습니다. 정상 검사 통과로 처리하지 않습니다.',
});
export function qualityView(report) {
  const unavailable=()=>({ status:'UNAVAILABLE',label:'확인 불가',messages:['호환되는 검사 기록이 없습니다.'],mode:'모드 확인 불가',version:'기록 없음' });
  if (!report || report.schemaVersion !== 1 || report.policyVersion !== 'vehicle-warnings-v1'
    || !['GAME_DESIGN','REALISTIC_PHOTO','LEGACY'].includes(report.mode)
    || !Array.isArray(report.codes) || !report.codes.every(c=>typeof c==='string')) return unavailable();
  const labels = { OK: '측정 항목의 경고 없음', WARNING: '확인할 경고 있음', UNAVAILABLE: '확인 불가', NOT_APPLICABLE: '적용 대상 아님', NOT_RUN: '미실행' };
  if (!Object.hasOwn(labels,report.status) || (report.status==='OK' && report.codes.length) || (report.status==='WARNING' && !report.codes.length)) return unavailable();
  return { status:report.status,label:labels[report.status],messages:report.codes.map(c=>Object.hasOwn(CODES,c)?CODES[c]:'이 검사 항목의 결과는 확인할 수 없습니다.'),mode:report.mode,version:report.policyVersion };
}

import { useEffect, useState } from 'react';
import { getVehicleQuality } from '../api/vehicleApi.js';
import { sessionVersion } from '../api/v1.js';
import { qualityView } from '../vehicle/qualityView.js';

export function VehicleQualitySummary({ report, title = '차체 형태 경고' }) {
  const view = qualityView(report);
  return <section aria-label={title}>
    <b>{title}: {view.label}</b>
    <ul>{view.messages.map((text,i)=><li key={i}>{text}</li>)}</ul>
    <p>검사 버전: {view.version} · {view.mode}</p>
    {report?.source==='ARCHIVED_SERVER_MEASUREMENTS' && <p>기존 서버 측정 기록을 재사용했습니다. 파일을 새로 검사한 결과는 아닙니다.</p>}
    {view.mode==='GAME_DESIGN' && <p>손그림·게임 스타일의 자유로운 모양을 허용합니다. 일반 자동차 형태를 요구하지 않습니다.</p>}
    {view.mode==='REALISTIC_PHOTO' && <p>사진 기반 결과입니다. 원본 재현·재질 정확도는 이번 검사 대상이 아닙니다.</p>}
    <p>분리 조각·실루엣/색상 유사도·좌석 관통·사람의 만족도는 측정하지 않았습니다. 경고가 없다는 것이 원본 재현이나 외관 만족을 보장하지 않습니다.</p>
  </section>;
}

export default function VehicleQualityPanel({ assetId, revision }) {
  const epoch=sessionVersion(), [loaded,setLoaded]=useState(null);
  useEffect(()=>{
    let active=true;setLoaded(null);
    getVehicleQuality(assetId).then(data=>{
      if(active && epoch===sessionVersion()) {
        if(data.enabled && data.vehicleAssetId!==assetId) throw new Error('wrong target');
        setLoaded({data,assetId,epoch,revision});
      }
    }).catch(()=>{if(active && epoch===sessionVersion())setLoaded({failed:true,assetId,epoch,revision});});
    return ()=>{active=false;};
  },[assetId,revision,epoch]);
  if(!loaded || loaded.assetId!==assetId || loaded.epoch!==epoch || loaded.revision!==revision) return null;
  if(loaded.failed) return <p role="status">새 경고 검사 기록을 조회하지 못했습니다. 확인 불가 상태이며 편집·저장은 계속 사용할 수 있습니다.</p>;
  if(!loaded.data.enabled) return null;
  const data=loaded.data;
  return <aside aria-label="자동 품질 검사 기록">
    {data.inspectionTarget?.source==='ORIGINAL_GLB' && <p>차체 기술 검사와 형태 경고는 생성 당시 원본 파일 기준입니다. 현재 저장 외형: {data.inspectionTarget.appearanceRevision}판.</p>}
    <p>생성 당시 필수 기술 검사: {data.technicalStatus==='PASSED'?'통과':data.technicalStatus==='FAILED'?'차단':'확인 불가'}</p>
    <VehicleQualitySummary report={data.dimensions} />
    <VehicleQualitySummary report={data.seat} title="저장된 좌석 범위 경고" />
    {data.visual && <VehicleQualitySummary report={data.visual} title="저장 외형 수정본 검사" />}
    <p>좌석 경고는 마지막 저장값 기준이며, 차체를 감싼 상자 범위와의 거리만 확인합니다. 실제 표면·내부 관통 검사가 아닙니다.</p>
  </aside>;
}

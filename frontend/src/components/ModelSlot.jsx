// 3D 모델 자리: 변환 담당 서비스가 만든 3D 모델이 들어올 곳
//  지금은 연결 전이라 그린 그림과 상태만 보여 줌 (modelUrl 이 생기면 여기에 3D 뷰어를 붙이면 됨)
//  status: idle(아직 안 바꿈) · converting(변환 중) · ready(완료) · failed(실패)
export default function ModelSlot({ item, status = item ? 'ready' : 'idle', message, size }) {
  const style = size ? { width: size, height: size } : undefined;
  if (status === 'converting') return <div className="model-slot wait" style={style}><span className="studio-spin" />3D로 바꾸는 중…</div>;
  if (status === 'failed') return <div className="model-slot wait failed" style={style}>3D로 바꾸지 못했어요<small>{message || '잠시 후 다시 해 주세요'}</small></div>;
  if (!item) return <div className="model-slot wait" style={style}>그림을 다 그리면<br />'3D로 바꾸기'를 눌러요</div>;
  return (
    <div className="model-slot" style={style}>
      <span className="model-art" style={{ background: item.kind === 'top' ? item.base : undefined }}><img src={item.art} alt="" /></span>
      <em className="model-badge">{item.modelUrl ? '🧊 3D 모델 준비됨' : '🧊 3D 모델 자리'}</em>
      {!item.modelUrl && <small className="model-note">3D 변환이 연결되면 여기에 보여요</small>}
    </div>
  );
}

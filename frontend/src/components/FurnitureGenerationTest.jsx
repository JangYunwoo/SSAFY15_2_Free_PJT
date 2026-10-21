import { useEffect, useRef, useState } from 'react';
import { furnitureTestApi } from '../api/furnitureTestApi.js';
import VehiclePreview from './VehiclePreview.jsx';

const STATUS = { QUEUED: '생성 대기', RUNNING: 'AI 모델 준비·생성 중', SUCCEEDED: '생성 완료', FAILED: '생성 실패', UNKNOWN: '연결 확인 필요' };

export default function FurnitureGenerationTest({ draft }) {
  const [category, setCategory] = useState('chair');
  const [job, setJob] = useState(null), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!job?.jobId || !['QUEUED', 'RUNNING'].includes(job.status)) return;
    const abort = new AbortController();
    let timer;
    const poll = async () => {
      try {
        const next = await furnitureTestApi.get(job.jobId, abort.signal);
        if (abort.signal.aborted) return;
        setJob(next);
        if (next.status === 'FAILED') setMessage(next.errorMessage);
        else if (next.status !== 'SUCCEEDED') timer = setTimeout(poll, 2000);
      } catch (error) { if (!abort.signal.aborted) { setMessage(error.message); setJob((value) => ({ ...value, status: 'UNKNOWN' })); } }
    };
    timer = setTimeout(poll, 1000);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [job?.jobId, job?.status === 'UNKNOWN']);
  const running = busy || ['QUEUED', 'RUNNING'].includes(job?.status);
  const generate = async () => {
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    setBusy(true); setMessage(''); setJob(null);
    try {
      const next = await furnitureTestApi.create({ image: draft.art, category }, abort.signal);
      if (!abort.signal.aborted) setJob(next);
    } catch (error) { if (!abort.signal.aborted) setMessage(error.message); }
    finally { if (!abort.signal.aborted) setBusy(false); }
  };
  return <section>
    <h3>가구 AI 생성 테스트</h3>
    <p className="shop-desc">보관한 그림을 Hunyuan3D로 변환해요. 테스트 결과는 미리보기와 GLB 다운로드로 확인하며, 집에는 아직 배치되지 않아요.</p>
    <label>가구 종류 <select value={category} disabled={running} onChange={(e) => setCategory(e.target.value)}>
      <option value="chair">의자</option><option value="table">탁자</option><option value="sofa">소파</option><option value="cabinet">수납장</option><option value="other">기타</option>
    </select></label>
    <button className="btn green" disabled={!draft || running} onClick={generate}>{running ? 'AI로 가구 생성 중…' : '보관한 그림으로 가구 생성 테스트'}</button>
    {job && <p role="status">{STATUS[job.status] || job.status} · {job.progressPercent || 0}%</p>}
    {message && <p role="alert">{message}</p>}
    {job?.status === 'UNKNOWN' && <button className="btn" onClick={() => { setMessage(''); setJob((value) => ({ ...value, status: 'RUNNING' })); }}>기존 생성 작업 다시 확인</button>}
    {job?.status === 'SUCCEEDED' && job.artifact?.modelUrl && <>
      <VehiclePreview url={job.artifact.modelUrl} fit="model" />
      <p>가로 {job.dimensions.width.toFixed(2)}m · 높이 {job.dimensions.height.toFixed(2)}m · 깊이 {job.dimensions.depth.toFixed(2)}m</p>
      <a className="btn" href={job.artifact.modelUrl} download={`${draft.name}.glb`}>생성한 가구 GLB 다운로드</a>
    </>}
  </section>;
}

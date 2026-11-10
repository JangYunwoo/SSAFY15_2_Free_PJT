import { useEffect, useRef, useState } from 'react';
import { furnitureTestApi } from '../api/furnitureTestApi.js';
import VehiclePreview from './VehiclePreview.jsx';
import { useI18n } from '../i18n.js';
import { shownMessage } from './creatorText.js';

const STATUS = { QUEUED: 'aiGenFurnQueued', RUNNING: 'aiGenFurnRunning', SUCCEEDED: 'aiGenFurnSucceeded', FAILED: 'aiGenFurnFailed', UNKNOWN: 'aiGenFurnUnknown' };
const CATEGORIES = [['chair', 'aiGenFurnChair'], ['table', 'aiGenFurnTable'], ['sofa', 'aiGenFurnSofa'], ['cabinet', 'aiGenFurnCabinet'], ['other', 'aiGenFurnOther']];

export default function FurnitureGenerationTest({ draft }) {
  const { t } = useI18n();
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
        if (next.status === 'FAILED') setMessage(shownMessage(next.errorMessage, null, 'aiGenFurnError'));
        else if (next.status !== 'SUCCEEDED') timer = setTimeout(poll, 2000);
      } catch (error) { if (!abort.signal.aborted) { setMessage(shownMessage(error.message, null, 'aiGenFurnError')); setJob((value) => ({ ...value, status: 'UNKNOWN' })); } }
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
    } catch (error) { if (!abort.signal.aborted) setMessage(shownMessage(error.message, null, 'aiGenFurnError')); }
    finally { if (!abort.signal.aborted) setBusy(false); }
  };
  return <section>
    <h3>{t('aiGenFurnTitle')}</h3>
    <p className="shop-desc">{t('aiGenFurnDesc')}</p>
    <label>{t('aiGenFurnCategory')} <select value={category} disabled={running} onChange={(e) => setCategory(e.target.value)}>
      {CATEGORIES.map(([value, key]) => <option key={value} value={value}>{t(key)}</option>)}
    </select></label>
    <button className="btn green" disabled={!draft || running} onClick={generate}>{running ? t('aiGenFurnGenerating') : t('aiGenFurnGenerate')}</button>
    {job && <p role="status">{STATUS[job.status] ? t(STATUS[job.status]) : job.status} · {job.progressPercent || 0}%</p>}
    {message && <p role="alert">{message}</p>}
    {job?.status === 'UNKNOWN' && <button className="btn" onClick={() => { setMessage(''); setJob((value) => ({ ...value, status: 'RUNNING' })); }}>{t('aiGenFurnRecheck')}</button>}
    {job?.status === 'SUCCEEDED' && job.artifact?.modelUrl && <>
      <VehiclePreview url={job.artifact.modelUrl} fit="model" />
      <p>{t('aiGenFurnSize', { width: job.dimensions.width.toFixed(2), height: job.dimensions.height.toFixed(2), depth: job.dimensions.depth.toFixed(2) })}</p>
      <a className="btn" href={job.artifact.modelUrl} download={`${draft.name}.glb`}>{t('aiGenFurnDownload')}</a>
    </>}
  </section>;
}

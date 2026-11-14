// One captured input/account session. No generation or billing side effects.
export function createInputCorrection({ drawings, upload, create, get, cancel, key,
  isCurrent = () => true, wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  let active = true, state = { items: {}, busy: false, note: '' };
  const files = {}, jobs = new Set(), listeners = new Set();
  const fresh = () => active && isCurrent();
  const emit = value => { state = { ...state, ...value }; listeners.forEach(fn => fn()); };
  const abandon = id => { Promise.resolve(cancel(id)).catch(() => {}); };
  return {
    get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    select(index, selected) {
      if (!fresh() || state.busy || !state.items[index]) return false;
      emit({ items: { ...state.items, [index]: { ...state.items[index], selected } } });
      return true;
    },
    selected() {
      if (!fresh() || state.busy) return null;
      return drawings.map((drawing, index) => ({ ...drawing,
        fileId: state.items[index]?.selected ? state.items[index].outputFileId : files[index]?.fileId,
      }));
    },
    async correct(index) {
      if (!fresh() || state.busy || !drawings[index]) return false;
      emit({ busy: true, note: '보정 중입니다. 실패하면 원본으로 진행할 수 있습니다.' });
      try {
        const file = files[index] ?? await upload(drawings[index].blob);
        if (!fresh()) return false;
        files[index] = file;
        let job = await create({ fileId: file.fileId, requestKey: key() });
        jobs.add(job.jobId);
        if (!fresh()) { abandon(job.jobId); return false; }
        while (fresh() && ['QUEUED', 'RUNNING'].includes(job.status)) {
          await wait(1500);
          if (!fresh()) return false;
          job = await get(job.jobId);
        }
        if (!fresh()) return false;
        if (job.status !== 'SUCCEEDED' || !job.outputFileId || !job.previewUrl)
          throw new Error('보정하지 못했습니다. 원본을 선택하거나 다시 보정해 주세요.');
        emit({ items: { ...state.items, [index]: { ...job, selected: false } },
          note: '원본과 비교하고 사용할 입력을 선택해 주세요. 시각적 품질은 아직 검증되지 않았습니다.' });
        return true;
      } catch (error) { if (fresh()) emit({ note: error.message }); return false; }
      finally { if (fresh()) emit({ busy: false }); }
    },
    dispose() { active = false; for (const id of jobs) abandon(id); listeners.clear(); },
  };
}

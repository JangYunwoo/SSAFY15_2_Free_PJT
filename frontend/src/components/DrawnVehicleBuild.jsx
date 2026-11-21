import { useEffect, useState } from 'react';
import DrawnVehiclePreview from './DrawnVehiclePreview.jsx';
import DrawnVehicleCustomizer from './DrawnVehicleCustomizer.jsx';
import { disposeModel, FALLBACK_TEXT, generateVehicle, STEPS } from '../vehicle/drawing3d/generate.js';
import { drawnBodyOptions, drawnBuildMinMs, pacedStep } from '../vehicle/drawing3d/dongleCar.js';
import { useI18n } from '../i18n.js';

const STEP_KEYS = Object.fromEntries(STEPS.map(({ id }) => [id, `drawnStep${id[0].toUpperCase()}${id.slice(1)}`]));
const FALLBACK_KEYS = {
  empty: 'drawnFallbackEmpty', 'no-background': 'drawnFallbackBackground', scribble: 'drawnFallbackScribble',
  degenerate: 'drawnFallbackThin', 'mesh-error': 'drawnFallbackMesh', 'ai-failed': 'drawnFallbackAi',
};

// ============================================================
//  그림 → 3D 탈것: 진행 단계 → (자동) 꾸미기 → 다 꾸민 모습
//  - request = { id, load: () => Promise<ImageData 모양>, reason?, view?, loadSide? } 가 바뀔 때마다 새로 만든다 (view 'front' = 부풀린 몸, 'both' = loadSide 옆 그림과 합침)
//  - symmetric: 앞모습 · 앞+옆 몸을 좌우 대칭으로 (차고 차 · 탈것만 넘김, 보트는 안 넘김)
//  - 실패해도 오류 화면으로 끝내지 않는다: 기본 3D 실루엣 + 왜 그렇게 됐는지 안내 → 그대로 꾸미기로
//  - 생성 결과를 바로 확정하지 않는다: 만들어지면 꾸미기 화면으로 바로 넘어감
//  - actions(model) 으로 다 꾸민 뒤의 다음 단계 버튼(타 보기 · 저장)을 붙인다
//  - 차고 자동차 그림(request.target 'car')은 그림 모양 대신 동글 세단 + 그림 색 (dongleCar.drawnBodyOptions)
//    동글 세단은 바로 만들어지므로 진행 단계를 2.5초에 걸쳐 차례로 보여 준 뒤 꾸미기로 (dongleCar.drawnBuildMinMs)
// ============================================================
export default function DrawnVehicleBuild({ request, onBack, onModel, actions, symmetric = false }) {
  const { t } = useI18n();
  const [state, setState] = useState({ step: 0, model: null, stage: 'build' });

  useEffect(() => {
    if (!request) return undefined;
    const ac = new AbortController();
    let made = null, ticker = null;
    setState({ step: 0, model: null, stage: 'build' });
    const body = drawnBodyOptions(request), minMs = drawnBuildMinMs(body), started = Date.now();
    if (minMs) ticker = setInterval(() => setState((s) => (s.model ? s : { ...s, step: pacedStep(Date.now() - started, minMs, STEPS.length) })), 100);
    (async () => {
      let image = null, sideImage = null;
      try { image = await request.load(); } catch { image = null; }
      try { sideImage = request.loadSide ? await request.loadSide() : null; } catch { sideImage = null; }
      if (ac.signal.aborted) return;
      // 그림을 못 읽어도 (빈 이미지로) 진행 → 생성기가 기본 실루엣으로 바꾼다
      const model = await generateVehicle(image ?? { width: 1, height: 1, data: new Uint8ClampedArray(4) }, {
        signal: ac.signal, view: request.view ?? 'side', sideImage, ...body, symmetric: symmetric === true,
        onStep: (_, i) => { if (!minMs) setState((s) => ({ ...s, step: i })); },   // 최소 시간이 있으면 ticker 가 단계를 넘김
      });
      if (minMs && !model.cancelled && !ac.signal.aborted) {
        const left = minMs - (Date.now() - started);
        if (left > 0) await new Promise((done) => { const id = setTimeout(done, left); ac.signal.addEventListener('abort', () => { clearTimeout(id); done(); }, { once: true }); });
      }
      clearInterval(ticker);
      if (model.cancelled || ac.signal.aborted) { if (!model.cancelled) disposeModel(model); return; }
      if (request.reason && model.fallback === false) model.notice = FALLBACK_TEXT[request.reason];
      made = model;
      setState({ step: STEPS.length, model, stage: 'customize' });
      onModel?.(model);
    })();
    // 섬에서 타는 중인 몸통(kept)은 놓지 않는다: 이제 섬의 차(engine)가 주인
    return () => { ac.abort(); clearInterval(ticker); if (made && !made.kept) disposeModel(made); };
  }, [request]); // onModel 이 바뀌어도 다시 만들지 않는다

  const { step, model, stage } = state;
  const pct = Math.round((Math.min(step + (model ? 0 : 0.5), STEPS.length) / STEPS.length) * 100);
  const notice = model?.notice ? t(FALLBACK_KEYS[request.reason] ?? 'drawnFallbackEmpty') : (model?.fallback ? t(FALLBACK_KEYS[model.reason] ?? 'drawnFallbackEmpty') : null);

  if (!model) {
    return (
      <div className="garage-wait drawn-wait" aria-live="polite">
        <div className="garage-spin" aria-hidden="true" />
        <b>{t(STEP_KEYS[STEPS[Math.min(step, STEPS.length - 1)].id])}…</b>
        <i className="garage-bar"><i style={{ width: `${Math.max(4, pct)}%` }} /></i>
        <ol className="drawn-steps">
          {STEPS.map((s, i) => <li key={s.id} className={i < step ? 'done' : i === step ? 'now' : ''}>{t(STEP_KEYS[s.id])}</li>)}
        </ol>
      </div>
    );
  }

  if (stage === 'customize') {
    return (
      <div className="garage-done drawn-done">
        {notice && <p className="drawn-notice" role="status">{notice}</p>}
        <DrawnVehicleCustomizer key={request.id} model={model} onDone={() => setState((s) => ({ ...s, stage: 'done' }))}>
          <button type="button" className="btn" onClick={onBack}>{t('drawnDrawAgain')}</button>
        </DrawnVehicleCustomizer>
      </div>
    );
  }

  return (
    <div className="garage-done drawn-done">
      <DrawnVehiclePreview model={model} />
      <p className="garage-size">
        {t('drawnDimensions', { body: model.kind === 'inflate' ? t('drawnBodyPrefix') : '', length: model.size.length.toFixed(2), width: model.size.width.toFixed(2), height: model.size.height.toFixed(2) })}
        {' · '}{t('drawnPreviewHelp')}
      </p>
      <div className="garage-actions">
        <button type="button" className="btn" onClick={onBack}>{t('drawnDrawAgain')}</button>
        <button type="button" className="btn" onClick={() => setState((s) => ({ ...s, stage: 'customize' }))}>{t('drawnCustomizeAgain')}</button>
        {actions?.(model)}
      </div>
    </div>
  );
}

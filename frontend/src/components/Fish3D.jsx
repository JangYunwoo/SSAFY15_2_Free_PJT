import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { fishModelFor, fishModelUrl, isMobileView, loadFishModels } from '../fishdex/fishModels.js';
import { useI18n } from '../i18n.js';

// 승인된 물고기 3D 미리보기 — 관리자 낚시 화면 전용. 폰 도감은 2D 그림만 쓴다 (3D 는 낚는 순간 필드에서).
// 3D 뷰어는 쓸 때만 불러온다 (three · GLTFLoader 묶음을 따로 받게)
const FishModelView = lazy(() => import('./FishModelView.jsx'));

/** 승인된 3D 가 있으면 지연 로드해 보여 주고, 없거나 못 불러오면 2D 그대로 */
export function Fish3D({ code, name, models = loadFishModels, mobile = isMobileView() }) {
  const { t } = useI18n();
  const [model, setModel] = useState(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    models().then((list) => { if (alive) setModel(fishModelFor(list, code)); }).catch(() => { if (alive) setModel(null); });
    return () => { alive = false; };
  }, [code, models]);
  const onFail = useCallback(() => setFailed(true), []);
  if (model === undefined) return null;
  const url = fishModelUrl(model, { mobile });
  if (!url || failed) return <p className="phone-hint">{t('fish3dNotReady')}</p>;
  return (
    <Suspense fallback={<p className="phone-hint">{t('fish3dLoading')}</p>}>
      <FishModelView url={url} name={name} mobile={mobile} onFail={onFail} />
    </Suspense>
  );
}

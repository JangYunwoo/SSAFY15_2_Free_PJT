import { useState } from 'react';
import { mainStory } from '../game/mainStory.js';
import { ui, useUi, toast } from '../game/ui.js';
import DrawCanvas from './DrawCanvas.jsx';

async function thumbnailDataUrl(blob) {
  if (!blob) throw new Error('낙서 이미지를 만들지 못했어요.');
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 256;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, 256, 256);
    return canvas.toDataURL('image/png');
  } finally {
    bitmap.close?.();
  }
}

export default function StoryDoodle() {
  const open = useUi((state) => state.storyDoodle);
  const [board, setBoard] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(null);
  if (!open) return null;

  const later = () => {
    ui.set({ storyDoodle: null });
    if (saved) return;
    toast('ㅋㅋ 오케이, 낙서판은 안 도망가. 생각나면 다시 열어 봐!');
  };
  const finish = async () => {
    if (!board || board.isEmpty()) { setError('선 하나나 밑그림 하나는 남겨 주세요.'); return; }
    setBusy(true); setError('');
    try {
      const thumbnail = await thumbnailDataUrl(await board.toBlob());
      await mainStory.firstDoodle(thumbnail);
      setSaved(thumbnail);
      toast('낙서를 메인 스토리 1단계 기록에 저장했어요.');
    } catch (e) {
      setError(e?.message || '낙서를 저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally { setBusy(false); }
  };

  return <div id="storyDoodle" className="panel-back" role="dialog" aria-modal="true" aria-label="레미의 첫 낙서">
    <div className="panel story-doodle-panel">
      <div className="shop-head">
        <div><h2>🎨 레미의 첫 낙서</h2><p>{saved ? '홍대 벽에 남긴 첫 작품이야. 천천히 구경해 봐!' : '잘 그릴 필요 없어. 낙서가 제일 힙해 ㅋㅋ'}</p></div>
        <button type="button" className="btn shop-x" onClick={later} disabled={busy}>{saved ? '닫기' : '나중에'}</button>
      </div>
      {saved ? <div className="story-doodle-saved" role="status">
        <img src={saved} alt="완성한 레미 벽 낙서" />
        <strong>레미의 홍대 벽 낙서에 기록 완료</strong>
        <p>서버의 메인 스토리 1단계 기록에 저장됐어요.</p>
        <button type="button" className="btn green big" onClick={later}>낙서 구경 끝내기</button>
      </div> : <>
        <div className="story-doodle-templates" aria-label="밑그림 고르기">
          <span>밑그림</span>
          <button type="button" className="btn" onClick={() => board?.addTemplate('face')} disabled={busy}>🙂 동그라미 얼굴</button>
          <button type="button" className="btn" onClick={() => board?.addTemplate('star')} disabled={busy}>⭐ 별</button>
          <button type="button" className="btn" onClick={() => board?.addTemplate('heart')} disabled={busy}>💗 하트</button>
        </div>
        <div className="story-doodle-board"><DrawCanvas onReady={setBoard} disabled={busy} vehicleGuide={false} label="레미 벽 낙서" square /></div>
        {error && <p className="story-doodle-error" role="alert">{error}</p>}
        <div className="garage-actions">
          <button type="button" className="btn" onClick={later} disabled={busy}>나중에</button>
          <button type="button" className="btn green big" onClick={finish} disabled={busy}>{busy ? '사진 찍는 중…' : '다 그렸어'}</button>
        </div>
      </>}
    </div>
  </div>;
}

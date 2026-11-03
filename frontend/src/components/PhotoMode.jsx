import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';

// 📷 폰 카메라: HUD 를 숨긴 채 걷고 시점을 돌리다가 셔터(Space)로 찰칵 → 미리 보고 내 기기에 저장
//  ui.photo = { shot: null | dataURL }
const fileName = () => {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `동글서울_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
};

export default function PhotoMode({ engine }) {
  const photo = useUi((s) => s.photo);
  if (!photo || !engine) return null;
  if (photo.shot) {
    return (
      <div id="photoMode" className="shot">
        <figure className="photo-preview panel">
          <img src={photo.shot} alt="방금 찍은 사진" />
          <figcaption className="btn-row">
            <a className="btn green" href={photo.shot} download={fileName()} onClick={() => sfx.gold()}>💾 저장하기</a>
            <button type="button" className="btn" onClick={() => engine.retakePhoto()}>다시 찍기</button>
            <button type="button" className="btn" onClick={() => engine.closePhoto()}>그만 (Esc)</button>
          </figcaption>
        </figure>
      </div>
    );
  }
  return (
    <div id="photoMode">
      <i className="photo-frame" aria-hidden="true" />
      <div className="photo-bar">
        <button type="button" className="btn" onClick={() => engine.closePhoto()}>✕ 그만</button>
        <button type="button" className="photo-shutter" aria-label="사진 찍기 (Space)" onClick={() => engine.snapPhoto()} />
        <span className="photo-tip">드래그 시점 · 휠 확대 · Space 찰칵</span>
      </div>
    </div>
  );
}

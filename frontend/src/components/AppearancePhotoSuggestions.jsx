import { useEffect, useState } from 'react';
import { analyzeAppearancePixels } from '../appearance/photoSuggestions.js';

export default function AppearancePhotoSuggestions({ target, palette = [], onPreview, onApply }) {
  const [photo, setPhoto] = useState(null), [candidates, setCandidates] = useState([]), [error, setError] = useState('');
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  const read = async (file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { setError('10MB 이하 PNG, JPEG, WebP를 골라 주세요.'); return; }
    const url = URL.createObjectURL(file), image = new Image();
    try {
      image.src = url; await image.decode();
      if (image.naturalWidth < 128 || image.naturalHeight < 128 || image.naturalWidth > 4096 || image.naturalHeight > 4096) throw new Error('128px 이상, 4096px 이하 이미지를 골라 주세요.');
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const scale = Math.max(128 / image.naturalWidth, 128 / image.naturalHeight);
      context.drawImage(image, (128 - image.naturalWidth * scale) / 2, (128 - image.naturalHeight * scale) / 2, image.naturalWidth * scale, image.naturalHeight * scale);
      const result = analyzeAppearancePixels(context.getImageData(0, 0, 128, 128).data, 128, 128, target, palette);
      setPhoto((old) => { if (old) URL.revokeObjectURL(old); return url; }); setCandidates(result); setError(''); onPreview(result[0]);
    } catch (reason) { URL.revokeObjectURL(url); setError(reason.message || '사진을 분석하지 못했어요.'); }
  };
  return <section className="appearance-photo-suggest">
    <label className="btn studio-file">📷 사진으로 추천받기<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { read(event.target.files?.[0]); event.target.value = ''; }} /></label>
    <small>실제 얼굴을 복원하지 않고 색과 명암으로 서울섬 스타일만 추천해요. 원본 사진은 서버에 보내지 않아요.</small>
    {photo && <img className="appearance-photo-source" src={photo} alt="추천에 사용한 사진" />}
    {candidates.length > 0 && <div className="appearance-suggestion-list">{candidates.map((candidate, index) => <div key={`${candidate.label}-${index}`}>
      <button type="button" onClick={() => onPreview(candidate)}>
        {candidate.color && <i style={{ background: candidate.color }} />}<b>{candidate.label}</b><span>확신 {candidate.confidence}%</span>
      </button>
      {onApply && <button type="button" className="appearance-apply" onClick={() => onApply(candidate)}>이 후보 적용</button>}
    </div>)}</div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

import { useEffect, useRef } from 'react';
import { drawPortrait, drawFacePart } from '../game/character.js';
import { avatarFace } from '../game/avatarFace.js';

// 동그란 얼굴 그림 (주민 카드 · 종류 고르기 · 냥시장 · 이름 옆 프로필) · part: 그 얼굴 부위만 크게 (옷장 · 성형외과 얼굴 칸)
//  part 가 없으면 실제 3D 캐릭터를 찍은 얼굴 (꾸민 모습 그대로) · WebGL 이 없으면 간단한 2D 그림으로
//  part 는 사람은 3D 얼굴에 입히는 실제 얼굴 그림에서 잘라 옴 · 동물은 얼굴이 입체라 간단한 그림으로
export default function Portrait({ look, size = 64, className = '', part = null }) {
  const ref = useRef(null);
  const key = JSON.stringify(look) + (part || '');
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (part && (look.type || 'human') === 'human') { drawFacePart(look, canvas, part); return; }
    const face = part ? null : avatarFace(look);
    if (!face?.url) { drawPortrait(look, canvas, part); return; }
    let live = true;
    const paint = (url) => {
      const img = new Image();
      img.onload = () => { if (!live) return; const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height); };
      img.src = url;
    };
    const first = face.url;
    paint(first);
    face.ready.then((url) => { if (live && url && url !== first) paint(url); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} width={size * 2} height={size * 2} className={`portrait ${className}`} style={{ width: size, height: size }} aria-hidden="true" />;
}

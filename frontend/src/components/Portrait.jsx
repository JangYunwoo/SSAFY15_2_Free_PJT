import { useEffect, useRef } from 'react';
import { drawPortrait, drawFacePart } from '../game/character.js';

// 동그란 얼굴 그림 (주민 카드 · 종류 고르기 · 냥시장) · part: 그 얼굴 부위만 크게 (옷장 · 성형외과 얼굴 칸)
//  사람은 3D 얼굴에 입히는 실제 얼굴 그림에서 잘라 옴 · 동물은 얼굴이 입체라 간단한 그림으로
export default function Portrait({ look, size = 64, className = '', part = null }) {
  const ref = useRef(null);
  const key = JSON.stringify(look) + (part || '');
  useEffect(() => {
    if (!ref.current) return;
    if (part && (look.type || 'human') === 'human') drawFacePart(look, ref.current, part);
    else drawPortrait(look, ref.current, part);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} width={size * 2} height={size * 2} className={`portrait ${className}`} style={{ width: size, height: size }} aria-hidden="true" />;
}

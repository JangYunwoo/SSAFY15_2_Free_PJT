import { useEffect, useRef } from 'react';
import { drawPortrait } from '../game/character.js';

// 동그란 얼굴 그림 (주민 카드 · 종류 고르기 · 냥시장) · part: 그 얼굴 부위만 민머리에 크게 (옷장 얼굴 칸)
export default function Portrait({ look, size = 64, className = '', part = null }) {
  const ref = useRef(null);
  const key = JSON.stringify(look) + (part || '');
  useEffect(() => { if (ref.current) drawPortrait(look, ref.current, part); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} width={size * 2} height={size * 2} className={`portrait ${className}`} style={{ width: size, height: size }} aria-hidden="true" />;
}

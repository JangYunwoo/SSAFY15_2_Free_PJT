import { useEffect, useState } from 'react';
import { avatarBodyShot } from '../game/avatarFace.js';
import { reelChipDelays } from '../game/finaleReel.js';
import Portrait from './Portrait.jsx';
import { useI18n } from '../i18n.js';

// 🎬 피날레 5초 그림 (따로 불러오는 묶음). 0~2.6초: 지금까지 한 일 칩이 하나씩 → 2.6~5초: 성공한 지금 모습
//  주인공은 내 캐릭터 생김새 그대로 (3D 캐릭터를 만세 자세로 찍은 그림 · WebGL 이 없으면 얼굴 그림)
//  불러오기에 실패하면 FinaleEnding 이 기록 요약으로 바꾼다.

const CONFETTI = ['#ff8fa3', '#ffd166', '#7fcb98', '#7bc8f6', '#c3a6ff', '#ff9f43'];

/** 내 캐릭터 온몸 그림 */
export function FinaleHero({ look }) {
  const [url, setUrl] = useState(null);
  const key = look ? JSON.stringify(look) : '';
  useEffect(() => {
    if (!look) return undefined;
    let live = true;
    let shot = null;
    try { shot = avatarBodyShot(look); } catch { shot = null; }
    setUrl(shot?.url || null);
    shot?.ready?.then((u) => { if (live && u) setUrl(u); }).catch(() => {});
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (url) return <img className="finale-reel-me" src={url} alt="" draggable={false} />;
  if (look) return <span className="finale-reel-me face"><Portrait look={look} size={120} /></span>;
  return <span className="finale-reel-me face emoji">🙋</span>;
}

export default function FinaleReel({ recap, look, reducedMotion = false }) {
  const { t } = useI18n();
  const delays = reelChipDelays(recap.chips.length, reducedMotion);
  return (
    <div className={`finale-reel${reducedMotion ? ' reduced' : ''}`} aria-hidden="true">
      <div className="finale-reel-sky" />
      <section className="finale-reel-montage">
        <b>{t('finaleWhatYouDid')}</b>
        <ul>
          {recap.chips.map((c, i) => <li key={c.id} style={{ animationDelay: `${delays[i]}ms` }}><span>{c.icon}</span>{c.text}</li>)}
        </ul>
      </section>
      <section className="finale-reel-hero">
        <div className="finale-reel-stage">
          {recap.home && <span className="finale-reel-prop home">{recap.home}</span>}
          <FinaleHero look={look} />
          {recap.car && <span className="finale-reel-prop car">{recap.car}</span>}
        </div>
        {!reducedMotion && <div className="finale-reel-confetti">
          {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length], animationDelay: `${2600 + (i % 6) * 120}ms` }} />)}
        </div>}
        <h2>{recap.title}</h2>
        <p>{recap.subtitle}</p>
      </section>
    </div>
  );
}

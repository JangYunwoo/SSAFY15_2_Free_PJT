import { GLOSSARY } from './adminWords.js';

/** 어려운 말: 점선 밑줄 + 마우스를 올리면(또는 키보드로 가면) 풀이가 보인다 */
export default function Term({ k, children }) {
  const tip = GLOSSARY[k];
  if (!tip) return children ?? k;
  return <abbr className="term" title={tip} tabIndex={0}>{children ?? k}</abbr>;
}

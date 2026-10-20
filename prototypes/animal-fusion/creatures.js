import { createHash } from 'node:crypto';

export const SPECIES = [
  { id: 'rabbit', name: '토끼', syllable: '토', english: 'rabbit', color: '#efe0ed', accent: '#dc91b3', feature: 'long pink-lined rabbit ears', personality: '호기심 많은' },
  { id: 'fox', name: '여우', syllable: '여', english: 'fox', color: '#eead6e', accent: '#a8623c', feature: 'a fluffy white-tipped fox tail and pointed ears', personality: '장난기 많은' },
  { id: 'cat', name: '고양이', syllable: '냥', english: 'cat', color: '#b9c7dc', accent: '#6d83aa', feature: 'triangular cat ears, whiskers and a curled tail', personality: '느긋한' },
  { id: 'bear', name: '곰', syllable: '곰', english: 'bear', color: '#bd9c81', accent: '#8b6751', feature: 'round bear ears and a soft stocky body', personality: '포근한' },
  { id: 'penguin', name: '펭귄', syllable: '펭', english: 'penguin', color: '#8bafba', accent: '#4d7388', feature: 'penguin flippers, a white belly and orange feet', personality: '씩씩한' },
  { id: 'owl', name: '부엉이', syllable: '부', english: 'owl', color: '#c6b5da', accent: '#87719d', feature: 'small owl wings and big round feather-ringed eyes', personality: '꿈꾸는' },
  { id: 'deer', name: '사슴', syllable: '슴', english: 'deer', color: '#d6b58a', accent: '#a67b50', feature: 'small branching deer antlers and white spots', personality: '수줍은' },
  { id: 'axolotl', name: '아홀로틀', syllable: '로', english: 'axolotl', color: '#efb4be', accent: '#d47f9e', feature: 'feathery pink external axolotl gills and a smiling face', personality: '방긋 웃는' },
];

export const BASE_CREATURES = SPECIES.map(s => ({
  id: s.id, name: s.name, generation: 0, source: 'base', parents: [],
  genes: { [s.id]: 1 }, description: `${s.personality} ${s.name}. 어떤 친구와 만나게 될까요?`,
  rarity: '기본 동물', image: `/art/${s.id}.svg`,
}));

export const MAX_GENERATION = 6;
export function recipeId(parents, mode) {
  return createHash('sha256').update(`v1:${mode}:${parents.map(p => p.id).sort().join(':')}`).digest('hex').slice(0, 24);
}

export function mixCreatures(parents, mode) {
  const ordered = [...parents].sort((a, b) => a.id.localeCompare(b.id));
  const genes = {};
  for (const parent of ordered) {
    for (const [id, weight] of Object.entries(parent.genes)) genes[id] = (genes[id] || 0) + weight / 2;
  }
  const species = Object.entries(genes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => SPECIES.find(s => s.id === id));
  const generation = Math.max(...parents.map(p => p.generation)) + 1;
  const name = species.slice(0, 4).map(s => s.syllable).join('') + (generation > 1 ? ` ${generation}세` : '몽');
  return {
    id: recipeId(parents, mode), name, genes, generation, source: mode,
    parents: ordered.map(p => p.id),
    description: `${species[0].personality} 새 친구! ${species.slice(0, 3).map(s => s.name).join(' · ')}의 매력을 물려받았어요.`,
    rarity: species.length >= 4 ? '환상종' : species.length >= 3 ? '희귀종' : '새로운 종',
    createdAt: new Date().toISOString(),
  };
}

export function imagePrompt(creature) {
  const genes = Object.entries(creature.genes).sort((a, b) => b[1] - a[1]);
  return [
    'Create one original adorable 2D animal hybrid sprite for a cozy animal-merging game.',
    'Draw ONE coherent imaginary animal, combining these inherited traits in one body, NOT separate animals or a collage:',
    ...genes.map(([id, weight]) => { const s = SPECIES.find(s => s.id === id); return `${Math.round(weight * 100)}% ${s.english}: ${s.feature}.`; }),
    'Full body, centered, front three-quarter view, round chubby silhouette, tiny paws, warm friendly expression.',
    'Hand-painted storybook illustration, soft pastel flat colors, subtle pencil texture, clean rounded outline.',
    'Transparent background. No text, no letters, no props, no border, no ground or scenery. Entire animal visible with generous padding.',
  ].join('\n');
}

// Offline illustrations are explicitly labeled as demo art in the UI.
export function creatureSvg(creature) {
  const species = Object.entries(creature.genes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => SPECIES.find(s => s.id === id));
  const primary = species[0], secondary = species[1] || primary;
  const has = id => species.some(s => s.id === id);
  const stroke = '#514c5b';
  const parts = [];
  if (has('fox')) parts.push(`<path d="M171 184 Q243 182 226 124 Q211 148 183 143 Q160 149 171 184" fill="${secondary.color}"/><path d="M222 144 Q232 132 226 124 Q215 141 205 144 L216 157Z" fill="#fff8ed"/>`);
  if (has('cat')) parts.push(`<path d="M177 194 Q237 199 217 158 Q203 137 194 157" fill="none" stroke="${secondary.accent}" stroke-width="15" stroke-linecap="round"/>`);
  if (has('owl') || has('penguin')) parts.push(`<ellipse cx="69" cy="164" rx="19" ry="37" transform="rotate(24 69 164)" fill="${secondary.accent}"/><ellipse cx="184" cy="164" rx="19" ry="37" transform="rotate(-24 184 164)" fill="${secondary.accent}"/>`);
  parts.push(`<ellipse cx="128" cy="175" rx="61" ry="51" fill="${primary.color}"/><ellipse cx="100" cy="217" rx="22" ry="11" fill="${has('penguin') ? '#e9ae66' : primary.accent}"/><ellipse cx="155" cy="217" rx="22" ry="11" fill="${has('penguin') ? '#e9ae66' : secondary.accent}"/><ellipse cx="128" cy="180" rx="35" ry="33" fill="#fff7ec" opacity=".8"/>`);
  if (has('axolotl')) parts.push(`<path d="M78 94 L48 77 M76 104 L42 104 M78 115 L49 132 M179 94 L208 77 M181 104 L214 104 M179 115 L207 132" stroke="#d47f9e" stroke-width="12" stroke-linecap="round"/>`);
  if (has('rabbit')) parts.push(`<ellipse cx="99" cy="62" rx="18" ry="47" transform="rotate(-13 99 62)" fill="${primary.color}"/><ellipse cx="156" cy="62" rx="18" ry="47" transform="rotate(13 156 62)" fill="${secondary.color}"/><ellipse cx="99" cy="58" rx="7" ry="28" transform="rotate(-13 99 58)" fill="#e7a5bd"/><ellipse cx="156" cy="58" rx="7" ry="28" transform="rotate(13 156 58)" fill="#e7a5bd"/>`);
  else if (has('cat') || has('fox')) parts.push(`<path d="M74 102 L69 43 Q90 39 112 83 M144 83 Q166 39 187 43 L182 102" fill="${secondary.color}"/><path d="M80 78 L78 57 L100 82 M157 82 L179 57 L176 78" fill="#e7a5bd" stroke="none"/>`);
  else if (has('bear')) parts.push(`<circle cx="86" cy="80" r="24" fill="${primary.color}"/><circle cx="170" cy="80" r="24" fill="${secondary.color}"/><circle cx="86" cy="80" r="12" fill="${primary.accent}"/><circle cx="170" cy="80" r="12" fill="${secondary.accent}"/>`);
  if (has('deer')) parts.push(`<path d="M99 82 L86 44 L70 34 M86 44 L93 26 M158 82 L171 44 L187 34 M171 44 L164 26" stroke="#a67b50" stroke-width="8" stroke-linecap="round" fill="none"/>`);
  parts.push(`<ellipse cx="128" cy="117" rx="64" ry="53" fill="${primary.color}"/>`);
  if (species.length > 1) parts.push(`<path d="M132 65 C214 60 213 171 132 170 Q157 124 132 65" fill="${secondary.color}" stroke="none"/>`);
  if (has('owl')) parts.push(`<ellipse cx="104" cy="112" rx="24" ry="25" fill="#fff7ec" stroke="none"/><ellipse cx="152" cy="112" rx="24" ry="25" fill="#fff7ec" stroke="none"/>`);
  if (has('deer')) parts.push(`<g fill="#fff8ed" stroke="none"><circle cx="89" cy="90" r="5"/><circle cx="168" cy="89" r="5"/><circle cx="81" cy="103" r="4"/></g>`);
  parts.push(`<g fill="${stroke}" stroke="none"><ellipse cx="105" cy="114" rx="5" ry="7"/><ellipse cx="151" cy="114" rx="5" ry="7"/></g><g fill="white" stroke="none"><circle cx="106" cy="111" r="1.7"/><circle cx="152" cy="111" r="1.7"/></g><ellipse cx="89" cy="132" rx="10" ry="5" fill="#e7a1b3" stroke="none" opacity=".7"/><ellipse cx="167" cy="132" rx="10" ry="5" fill="#e7a1b3" stroke="none" opacity=".7"/><path d="M123 129 Q128 125 133 129 L128 134Z" fill="${has('penguin') || has('owl') ? '#e9ae66' : stroke}" stroke="none"/><path d="M119 139 Q128 148 137 139" fill="none" stroke-width="2.5" stroke-linecap="round"/>`);
  if (has('cat')) parts.push(`<path d="M90 133 L68 129 M90 140 L67 143 M166 133 L188 129 M166 140 L189 143" fill="none" stroke-width="2" stroke-linecap="round"/>`);
  parts.push(`<ellipse cx="78" cy="176" rx="13" ry="19" transform="rotate(-20 78 176)" fill="${primary.color}"/><ellipse cx="179" cy="176" rx="13" ry="19" transform="rotate(20 179 176)" fill="${secondary.color}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><g stroke="${stroke}" stroke-width="3" stroke-linejoin="round">${parts.join('')}</g></svg>`;
}

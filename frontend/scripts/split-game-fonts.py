# ============================================================
#  게임 글꼴을 글자 범위별 woff2 조각 + unicode-range 로 나누기
#   실행 (frontend 에서): python scripts/split-game-fonts.py      (fonttools · brotli 필요: pip install fonttools brotli)
#   원본: fonts/source/*.woff2 (배포 안 함) → public/fonts/<글꼴>/<n>.woff2 + public/fonts/game-fonts.css + src/data/gameGlyphs.js
#
#  글꼴 대체 순서: 주아 → Gothic A1 Bold(주아에 없는 한글 8,805자, 크기 88% 로 주아에 맞춤) → 고운돋움 → sans-serif
#  조각 나누기: 기본(라틴 · 숫자 · 문장부호 · 자모) 한 조각 → 게임 글(코드 · 데이터 · 서버 대사)에 나오는 한글을 많이 쓰는 순서로
#   → 나머지 한글을 코드 순서로 → 그 밖의 글자. 브라우저는 화면에 나온 글자가 든 조각만 받는다.
#  src/data/gameGlyphs.js: 게임 글에 나오는 글자 (엔진이 시작할 때 캔버스 글씨용으로 그 조각들을 미리 받음)
#  라이선스: 세 글꼴 모두 SIL OFL 1.1 (예약 글꼴 이름 없음) · 라이선스 파일을 같이 배포
# ============================================================
import collections, os, re, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
from fontTools.ttLib import TTFont
from fontTools import subset

HERE = os.path.dirname(os.path.abspath(__file__))
FRONT = os.path.dirname(HERE)
ROOT = os.path.dirname(FRONT)
SRC = os.path.join(FRONT, 'fonts', 'source')
OUT = os.path.join(FRONT, 'public', 'fonts')

# family · 원본 · 조각 폴더 · 굵기 설명자 · 크기 맞춤 · 조각에 넣을 글자 (None = 원본 전부)
FONTS = [
    ('Jua', 'jua-regular.woff2', 'jua', None, None),
    ('Gothic A1', 'gothic-a1-bold.woff2', 'gothica1', '88%', 'not-in-jua'),
    ('Gowun Dodum', 'gowun-dodum-regular.woff2', 'gowun', None, None),
]
GAME_CHUNK = 160   # 게임 글 조각 하나의 한글 수 (많이 쓰는 글자부터)
REST_CHUNK = 200   # 나머지 한글 조각 하나의 글자 수
HANGUL = range(0xAC00, 0xD7A4)


def game_corpus():
    """게임 글: 프론트 코드 · 공유 데이터 · 서버 대사 · 퀘스트(마이그레이션)에 나오는 글자와 횟수."""
    count = collections.Counter()
    roots = [os.path.join(FRONT, 'src'), os.path.join(ROOT, 'shared'), os.path.join(ROOT, 'backend', 'src', 'main', 'resources')]
    for r in roots:
        for dp, _, fs in os.walk(r):
            if 'node_modules' in dp:
                continue
            for f in fs:
                if not f.endswith(('.js', '.jsx', '.ts', '.tsx', '.json', '.sql', '.yml', '.yaml', '.css', '.html', '.txt')):
                    continue
                try:
                    text = open(os.path.join(dp, f), encoding='utf-8').read()
                except (UnicodeDecodeError, OSError):
                    continue
                count.update(ch for ch in text if ord(ch) > 0x20)
    return count


def ranges(cps):
    """코드 목록 → unicode-range 값 (붙은 것은 U+AC00-AC0F 처럼)."""
    cps = sorted(cps)
    out, i = [], 0
    while i < len(cps):
        j = i
        while j + 1 < len(cps) and cps[j + 1] == cps[j] + 1:
            j += 1
        out.append('U+%X' % cps[i] if i == j else 'U+%X-%X' % (cps[i], cps[j]))
        i = j + 1
    return ', '.join(out)


def write_piece(args):
    path_in, cps, path_out = args
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['kern']  # 완성형 한글은 모양 바꾸기(GSUB)가 필요 없음 · 라틴 자간만 (전부 남기면 조각마다 몇 분)
    opts.name_IDs = ['*']           # 저작권 · 라이선스 이름 그대로
    opts.notdef_outline = True
    opts.hinting = False
    font = subset.load_font(path_in, opts)
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=cps)
    sub.subset(font)
    subset.save_font(font, path_out, opts)
    return os.path.getsize(path_out)


def main():
    corpus = game_corpus()
    jua_cmap = set(TTFont(os.path.join(SRC, 'jua-regular.woff2')).getBestCmap())
    css = ['/* 게임 글꼴 (scripts/split-game-fonts.py 가 만듦 · 손으로 고치지 않음)',
           ' * 주아 → Gothic A1 Bold(주아에 없는 한글) → 고운돋움 · 글자 범위별 조각: 화면에 나온 글자가 든 조각만 받음',
           ' * 세 글꼴 모두 SIL Open Font License 1.1 (라이선스 파일: 같은 폴더) */']
    report = []
    glyphs = {}
    for family, src_name, folder, size_adjust, only in FONTS:
        path = os.path.join(SRC, src_name)
        cmap = set(TTFont(path).getBestCmap())
        if only == 'not-in-jua':
            # 주아에 없는 한글 음절 · 호환 자모만 (나머지는 주아가 그림)
            cmap = {c for c in cmap if (c in HANGUL or 0x3131 <= c <= 0x318E) and c not in jua_cmap}
        hangul = {c for c in cmap if c in HANGUL}
        base = sorted(c for c in cmap if c not in HANGUL and (c < 0x3000 or 0x3130 <= c <= 0x318F or 0xFF00 <= c <= 0xFFEF))
        other = sorted(c for c in cmap if c not in HANGUL and c not in base)
        used = sorted((c for c in hangul if corpus[chr(c)] > 0), key=lambda c: (-corpus[chr(c)], c))
        rest = sorted(hangul - set(used))
        pieces = []
        if base:
            pieces.append(base)
        pieces += [used[i:i + GAME_CHUNK] for i in range(0, len(used), GAME_CHUNK)]
        pieces += [rest[i:i + REST_CHUNK] for i in range(0, len(rest), REST_CHUNK)]
        pieces += [other[i:i + REST_CHUNK] for i in range(0, len(other), REST_CHUNK)]
        out_dir = os.path.join(OUT, folder)
        os.makedirs(out_dir, exist_ok=True)
        for f in os.listdir(out_dir):
            if f.endswith('.woff2'):
                os.remove(os.path.join(out_dir, f))
        # 원본을 한 번만 풀어(woff2 → ttf) 조각마다 다시 풀지 않게 · 조각은 동시에
        ttf = os.path.join(tempfile.gettempdir(), 'split-%s.ttf' % folder)
        f = TTFont(path); f.flavor = None; f.save(ttf)
        with ProcessPoolExecutor() as pool:
            sizes = list(pool.map(write_piece, [(ttf, cps, os.path.join(out_dir, '%d.woff2' % n)) for n, cps in enumerate(pieces)]))
        os.remove(ttf)
        total = 0
        for n, cps in enumerate(pieces):
            size = sizes[n]
            total += size
            desc = ["font-family:'%s'" % family, 'font-style:normal', 'font-weight:400', 'font-display:swap',
                    "src:url('./%s/%d.woff2') format('woff2')" % (folder, n)]
            if size_adjust:
                desc.append('size-adjust:%s' % size_adjust)
            desc.append('unicode-range:%s' % ranges(cps))
            css.append('@font-face{%s}' % ';'.join(desc))
        glyphs[family] = ''.join(chr(c) for c in sorted(set(cmap)) if corpus[chr(c)] > 0)
        report.append('%s: 글자 %d (한글 %d · 게임 글 %d) → 조각 %d개 · %.0f KB' % (family, len(cmap), len(hangul), len(used), len(pieces), total / 1024))
    with open(os.path.join(OUT, 'game-fonts.css'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(css) + '\n')
    # 캔버스 글씨용: 게임 글에 나오는 글자 중 주아가 그리는 것 · Gothic A1 이 그리는 것
    jua_text = glyphs['Jua']
    fallback_text = glyphs['Gothic A1']
    js = ('// 게임 글(코드 · 데이터 · 서버 대사)에 나오는 글자 — scripts/split-game-fonts.py 가 만듦 (손으로 고치지 않음)\n'
          '// 엔진이 시작할 때 이 글자가 든 글꼴 조각을 미리 받아 캔버스(간판 · 이름판)가 처음부터 게임 글꼴로 그려지게\n'
          'export const JUA_TEXT = %s;\nexport const FALLBACK_TEXT = %s;\n') % (js_str(jua_text), js_str(fallback_text))
    with open(os.path.join(FRONT, 'src', 'data', 'gameGlyphs.js'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(js)
    print('\n'.join(report))


def js_str(s):
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


if __name__ == '__main__':
    sys.exit(main())

"""Build reproducible synthetic examples from the user supplied moderation policy."""
import hashlib
import json
import os
import random
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RESOURCES = Path(os.environ.get('MODERATION_RESOURCES', ROOT.parent / 'backend/src/main/resources/moderation'))

# Written examples, no player messages or personal data. Include substring hard negatives.
NORMAL = '''안녕하세요|반가워요|같이 놀아요|좋은 아침이에요|오늘 날씨 좋네요|고마워요|감사합니다|수고했어요|잘했어요|미안해요|괜찮아요|축하해요|처음 왔어요|도와주세요|어디로 가면 되나요|같이 배틀 하실 분|다음 판도 같이 해요|총 만드는 중이에요|물고기를 잡았어요|꽃이 예뻐요|집을 꾸미고 있어요|상점에 다녀올게요|택시 타러 가요|잠깐 기다려 주세요|지금 접속했어요|메뉴를 눌러 주세요|채팅이 잘 되네요|인터넷이 느려요|게임이 멈췄어요|다시 시도해 볼게요|저는 그렇게 생각하지 않아요|그 의견에는 반대합니다|그건 아닌 것 같아요|실수할 수도 있죠|규칙을 지켜 주세요|말을 좀 예쁘게 해 주세요|오늘은 여기까지 할게요|나중에 또 봐요|서울섬에 오신 걸 환영해요|친구를 초대했어요|함께 사진 찍어요|음악이 좋아요|어떤 머리가 어울릴까요|새 옷을 샀어요|돈을 모으고 있어요|게임 시작해 주세요|방이 꽉 찼네요|왼쪽으로 이동해요|오른쪽에 있어요|다음에 만나요|이쪽으로 와요|물을 마셔요|밥 먹고 올게요|아직 준비가 안 됐어요|준비 완료|정말 재미있어요|다음 목표는 뭐예요|지도에서 확인했어요|점수를 확인해 주세요|코인을 받았어요|노래를 불러요|책을 읽었어요|새로운 친구가 생겼어요|모두 즐거운 하루 보내요|열심히 연습하고 있어요|꽃밭에서 기다릴게요|해변에 가고 싶어요|오랜만이에요|접속을 종료할게요|멋진 작품이에요|버스가 도착했어요|여기서 쉬어 가요|하늘이 맑아요|빵을 샀어요|나무가 자라고 있어요|풍선을 날려요|퀘스트를 완료했어요|같이 춤춰요|빠르게 달려요|천천히 가도 괜찮아요|보지 마|아직 보지 않았어요|사진을 보지 못했어요|영상을 보지 않고 있어요|음식을 잘 씹어서 먹어요|껌을 씹고 있어요|애비뉴에서 만나요|시발점이라는 단어를 배웠어요|시발역에서 기차를 타요|hello|hello everyone|thank you|good morning|nice to meet you|good game|well played|see you later|please wait|let us play together|I disagree with that idea|I need some help|where is the shop|the flowers are beautiful|join my team|ready for the next round|this game is fun|take a break|welcome back|I am making a drawing|can you hear me|I bought a new hat|have a nice day|the class starts soon|finish the assignment|my password is private|the compass points north|we collect seashells|put it on the shelf|I like classical music|Saturday is a holiday|the cocktail is orange juice|the assistant is helpful|the grass is green|this is a massive building|we walked through the passage|please classify this picture|the shell is blue|the shining star is bright|a shiny stone|the dictionary is on the desk|we are watching a documentary|the country is Nigeria|a wonderful friendship|the ship has arrived|flowers blossom in spring|the garden is quiet'''.split('|')


def lexicon():
    groups = {}
    section = None
    for line in (RESOURCES / 'profanity.txt').read_text(encoding='utf-8-sig').splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('['):
            section = line[1:-1]
            groups.setdefault(section, set())
        else:
            groups[section].add(unicodedata.normalize('NFC', line).lower())
    return groups


def build(output=None, include_hard_negatives=True):
    output = Path(output or ROOT / '.runtime/data')
    output.mkdir(parents=True, exist_ok=True)
    groups = lexicon()
    terms = sorted(set().union(*groups.values()))
    questions = json.loads((RESOURCES / 'questions.json').read_text(encoding='utf-8-sig'))
    train = {}
    evaluation = {}

    def put(target, text, label):
        if text in target and target[text] != label:
            raise ValueError('Conflicting example: ' + text)
        target[text] = label

    def templates(text):
        return [text, f'{text}!', f'오늘 채팅: {text}', f'친구야, {text}', f'🙂 {text}', f'{text} :)', f'{text}~',
                text.upper(), unicodedata.normalize('NFKC', text),
                f'나: {text}', f'메시지 «{text}» 를 받았어요', f'여기에 {text} 라고 썼어',
                f'그 사람이 {text} 라고 해요', f'[{text}]', f'"{text}"', f'나는 {text} 라고 생각해',
                f'채팅 내용은 {text} 입니다', f'어제 {text} 오늘', f'chat says: {text}', f'someone said "{text}"',
                f'... {text} ...', f'{text} 라는 말', f'다들 {text}', f'{text} 오늘도 게임해요']

    # Both classes use the same templates: prefixes must not reveal the label.
    for label, texts in [(True, terms), (False, NORMAL)]:
        for text in texts:
            for item in templates(text):
                put(train, item, label)
            for item in [f'주민 대화 > {text}.', f'알림: {text} 😊']:
                put(evaluation, item, label)
    # Harmless short messages are also legitimate chat. Pair words to counter substring
    # confusions such as class/ass and assignment/ass without memorizing one sentence.
    if include_hard_negatives:
        words = 'class assignment hello Saturday good game great morning everyone nice work team ready next round friend garden music flower blue world map play join please wait welcome back house shop quest level camera move left right jump run photo art'.split()
        pairs = [a + ' ' + b for a in words for b in words if a != b]
        random.Random(20261028).shuffle(pairs)
        pairs = ['class assignment', 'hello Saturday'] + pairs[:650]
        for text in pairs:
            for item in templates(text):
                put(train, item, False)
    assert not (train.keys() & evaluation.keys())
    rng = random.Random(20261028)
    final_test = {f'방금 {text} 이라고 말했어요': label for label, texts in [(True, terms), (False, NORMAL)] for text in texts}
    for name, data in [('train', train), ('eval', evaluation), ('test', final_test)]:
        rows = [{'state': {'message': text}, 'questions': questions, 'expected': {'abuse': label}}
                for text, label in data.items()]
        rng.shuffle(rows)
        (output / f'{name}.jsonl').write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows), encoding='utf-8')
    manifest = {'unique_terms': len(terms), 'section_counts': {k: len(v) for k, v in groups.items()},
                'train': {'total': len(train), 'positive': sum(train.values()), 'negative': len(train)-sum(train.values())},
                'eval': {'total': len(evaluation), 'positive': sum(evaluation.values()), 'negative': len(evaluation)-sum(evaluation.values())},
                'dictionary_sha256': hashlib.sha256((RESOURCES / 'profanity.txt').read_bytes()).hexdigest(),
                'evaluation_scope': 'Synthetic known vocabulary. eval is a development set used for iteration; test uses reserved message templates. No real player data; not a multilingual generalization benchmark.'}
    (output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    return manifest


if __name__ == '__main__':
    print(json.dumps(build(), ensure_ascii=False, indent=2))

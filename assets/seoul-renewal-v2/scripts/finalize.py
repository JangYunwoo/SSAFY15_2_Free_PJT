from pathlib import Path
import json,zipfile,math
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[1]
catalog=json.loads((ROOT/'exports/catalog.json').read_text(encoding='utf-8'))
font=ImageFont.truetype('C:/Windows/Fonts/malgun.ttf',21);small=ImageFont.truetype('C:/Windows/Fonts/malgun.ttf',14)
categories=['현대 건축·대형 시설','상점·거리·주택','공원·야외 시설']
for variant in ['exterior','interior']:
    for ci,category in enumerate(categories):
        items=[a for a in catalog['assets'] if a['category']==category and (variant=='exterior' or a['interior'])]
        rows=math.ceil(len(items)/4);sheet=Image.new('RGB',(1600,88+rows*350),(18,30,35));draw=ImageDraw.Draw(sheet)
        draw.text((25,22),f"SEOUL / {category} · {'외관' if variant=='exterior' else '내부'} {len(items)}종",font=font,fill='#e7efe7')
        for j,a in enumerate(items):
            path=ROOT/'renders'/f"{a['id']}_{variant}.png"
            if not path.exists():continue
            im=Image.open(path).convert('RGB');im.thumbnail((384,307));tile=Image.new('RGB',(384,307),(167,180,176));tile.paste(im,((384-im.width)//2,(307-im.height)//2))
            x=8+(j%4)*400;y=80+(j//4)*350;sheet.paste(tile,(x,y));draw.text((x+8,y+313),a['title']+(' · 기존 리뉴얼' if a['id']=='ddp' else ''),font=small,fill='#e7efe7')
        sheet.save(ROOT/'renders'/f'contact-{ci+1}-{variant}.jpg',quality=92)
if (ROOT/'reports/validation.json').exists():
    validation=json.loads((ROOT/'reports/validation.json').read_text())
    assert validation['status']=='PASS' and len(validation['assets'])==66
    target=ROOT/'packages/seoul-photo-renewal-v2.zip'
    target.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,6) as z:
        for directory in ['exports','sources','renders','scripts','docs','reports']:
            for file in (ROOT/directory).rglob('*'):
                if file.is_file() and file.suffix not in ('.blend1','.pyc') and '__pycache__' not in str(file):z.write(file,file.relative_to(ROOT))
        for name in ['README.md','viewer.html','serve.mjs','references/search-log.json']:
            z.write(ROOT/name,name)
    print('PACKAGE_OK',target.stat().st_size)
print('CONTACTS_OK',len(catalog['assets']))

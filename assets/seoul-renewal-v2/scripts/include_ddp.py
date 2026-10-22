"""Include the already photo-rebuilt DDP without pretending it was rebuilt again."""
from pathlib import Path
import shutil,json
ROOT=Path(__file__).resolve().parents[1];OLD=ROOT.parent/'seoul-buildings'
for old,new,render in [('ddp','ddp_exterior','ddp_hero'),('ddp_interior','ddp_interior','ddp_interior_overview')]:
    for folder,suffix in [('exports','.glb'),('sources','.blend')]:shutil.copy2(OLD/folder/(old+suffix),ROOT/folder/(new+suffix))
    shutil.copy2(OLD/'renders'/(render+'.png'),ROOT/'renders'/(new+'.png'))
    meta=json.loads((OLD/'exports'/(old+'.json')).read_text());meta.update({'asset':new,'legacy_id':'ddp','variant':new.rsplit('_',1)[1],'provenance':'Previously authored photo rebuild; reviewed against Google references and included unchanged.','source_original':f'assets/seoul-buildings/{old}'})
    (ROOT/'exports'/(new+'.json')).write_text(json.dumps(meta,indent=2),encoding='utf-8')
print('DDP_INCLUDED_UNCHANGED',2)

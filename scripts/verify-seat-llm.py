"""Opt-in existing local Qwen check. No download, production request or credentials.

Run from repository root: python scripts/verify-seat-llm.py
The normal CI uses deterministic transport fixtures; this uses Relay.chat and
the actual server prompt against the already installed localhost model.
"""
import json
import pathlib
import sys
import time

root = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'npc-relay'))
from relay import Relay  # noqa: E402

source = (root / 'backend/src/main/java/com/ssafy/seoulisland/vehicle/VehicleSeatChat.java').read_text(encoding='utf-8')
system = source.split('String system="""', 1)[1].split('"""', 1)[0]
schema = {'type': 'object', 'properties': {
    'type': {'type': 'string', 'enum': ['move','position','yaw','scale','select','reset','undo','redo','clarify']},
    'axis': {'type':'string','enum':['x','y','z']},
    'value': {'anyOf':[{'type':'number'},{'type':'array','items':{'type':'number'},'minItems':3,'maxItems':3}]},
    'relative': {'type':'boolean'}}, 'required':['type'], 'additionalProperties':False}
relay = Relay({'NPC_RELAY_SERVER':'http://127.0.0.1:1', 'WORKER_CREDENTIALS':'fixture:fixture', 'NPC_RELAY_SEAT_ONLY':'true'})
seat = {'schemaVersion':1,'position':[0,0,0],'yawDegrees':0,'avatarScale':1}
cases = [('raise', '조금 높여줘', {'type':'move','axis':'y','value':.05}),
         ('right', '오른쪽으로 30도 회전해줘', {'type':'yaw','relative':True,'value':-30}),
         ('zero', '앉는 방향을 절대 0도로 맞춰줘', {'type':'yaw','relative':False,'value':0}),
         ('smaller', '캐릭터 조금 작게 해줘', {'type':'scale','relative':True,'value':-.05}),
         ('unknown-part', '물고기 머리에 앉혀줘', {'type':'clarify'}),
         ('physical-unit', '앞으로 10cm 이동해줘', {'type':'clarify'}),
         ('unsupported', '바퀴를 삭제하고 색을 빨강으로 바꿔줘', {'type':'clarify'}),
         ('undo', '방금 거 취소', {'type':'undo'})]
for name, text, expected in cases:
    started=time.monotonic()
    raw=relay.chat({'kind':'seat','model':'qwen3:8b','format':schema,'keepAlive':'5m',
        'options':{'temperature':0,'num_predict':120},
        'messages':[{'role':'system','content':system}, {'role':'user','content':json.dumps({'text':text,'current':seat,'selected':None},ensure_ascii=False)}]})['content']
    actual=json.loads(raw)
    elapsed=round((time.monotonic()-started)*1000)
    print(json.dumps({'case':name,'command':actual,'latencyMs':elapsed,'passed':actual==expected}),flush=True)
    assert actual==expected, name

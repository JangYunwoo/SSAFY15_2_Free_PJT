import json
import secrets
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime
from pathlib import Path

import requests
from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parents[2]
RUNTIME = ROOT / 'backend/.runtime'
ACCOUNTS = RUNTIME / 'roulette-e2e-accounts.json'
EVIDENCE = ROOT / 'docs/evidence/casino-roulette-live'
BASE = 'http://localhost:8080'
DATABASE = 'seoulisland_roulette_e2e'


def sql(query):
    result = subprocess.run(['docker', 'exec', '-i', 'seoulisland-postgres', 'psql', '-U', 'seoulisland',
                             '-d', DATABASE, '-v', 'ON_ERROR_STOP=1', '-tA'], input=query, text=True,
                            capture_output=True, check=True, encoding='utf-8')
    return result.stdout.strip()


class Player:
    def __init__(self, account):
        self.account = account
        self.http = requests.Session()
        self.csrf = self.call('GET', '/auth/csrf')
        self.call('POST', '/auth/login', {'loginId': account['loginId'], 'password': account['password']})
        self.csrf = self.call('GET', '/auth/csrf')
        self.socket = None

    def call(self, method, path, body=None, key=None, expect=200):
        headers = {}
        if method != 'GET' and getattr(self, 'csrf', None):
            headers[self.csrf['headerName']] = self.csrf['token']
        if key:
            headers['Idempotency-Key'] = key
        response = self.http.request(method, BASE + '/api/v1' + path, json=body, headers=headers, timeout=15)
        if response.status_code != expect:
            raise AssertionError(f'{method} {path}: expected {expect}, got {response.status_code}: {response.text[:300]}')
        return response.json() if response.content else None

    def enter(self):
        cookie = '; '.join(f'{c.name}={c.value}' for c in self.http.cookies)
        self.socket = connect(BASE.replace('http', 'ws') + '/ws/island',
                              additional_headers={'Cookie': cookie}, origin='http://localhost:5173')
        self.socket.send(json.dumps({'t': 'hello', 'name': self.account['nickname'], 'look': {},
                                     'pl': 'shop:casino', 'x': 0, 'y': 0, 'z': 0}))
        while True:
            message = json.loads(self.socket.recv(timeout=10))
            if message.get('t') == 'welcome':
                break
        def drain():
            try:
                for _ in self.socket:
                    pass
            except Exception:
                pass
        threading.Thread(target=drain, daemon=True).start()

    def pulse(self):
        self.socket.send(json.dumps({'t': 'move', 'pl': 'shop:casino', 'x': 0, 'y': 0, 'z': 0, 'a': 'idle'}))

    def close(self):
        if self.socket:
            self.socket.close()


def setup():
    assert not ACCOUNTS.exists(), 'Use existing dedicated test accounts instead of creating duplicates.'
    accounts = []
    for role in ('http1', 'http2', 'browser1', 'browser2'):
        suffix = uuid.uuid4().hex[:8]
        account = {'role': role, 'loginId': 'r' + suffix, 'password': secrets.token_urlsafe(20),
                   'nickname': '룰렛' + suffix[:5]}
        session = requests.Session()
        csrf = session.get(BASE + '/api/v1/auth/csrf', timeout=10).json()
        response = session.post(BASE + '/api/v1/auth/signup', json={k: account[k] for k in ('loginId','password','nickname')},
                                headers={csrf['headerName']: csrf['token']}, timeout=15)
        assert response.status_code == 201, response.text[:200]
        account['playerId'] = response.json()['player']['id']
        player_id = str(uuid.UUID(account['playerId']))
        sql(f"""BEGIN;
            UPDATE players SET coin_balance=coin_balance+200000,row_version=row_version+1 WHERE id='{player_id}';
            INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,reason_id)
                SELECT id,200000,coin_balance,'ADMIN_ADJUSTMENT',gen_random_uuid() FROM players WHERE id='{player_id}';
            UPDATE main_story_progress SET status='COMPLETED',current_chapter=6,max_reached_chapter=6,
                completed_at=now(),updated_at=now() WHERE player_id='{player_id}';
            COMMIT;""")
        player = Player(account)
        player.call('PUT', '/me/customization/profile', {'type':'human','gender':'m','skin':'#ffdcbf','hair':'#6b4226',
                    'shirt':'#ffffff','pants':'#4a6fa5','eyes':'dot','nose':'base','mouth':'small','hairStyle':'short',
                    'top':'tee','bottom':'pants'})
        story = player.call('GET', '/me/main-story')
        for chapter in story['pendingCompletionChapters']:
            player.call('POST', f'/me/main-story/completions/{chapter}/ack')
        player.enter()
        exchange = player.call('POST', '/casino/chips/exchange', {'direction':'BUY','quantity':1000}, 'fixture-' + suffix)
        assert exchange['chipBalance'] == 1000
        account['initialChipBalance'] = exchange['chipBalance']
        account['initialCoinBalance'] = exchange['coinBalance']
        player.close()
        accounts.append(account)
    ACCOUNTS.write_text(json.dumps({'baseUrl': BASE, 'database':DATABASE, 'accounts':accounts}, ensure_ascii=False, indent=2), encoding='utf-8')
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / 'fixture.json').write_text(json.dumps({'database':DATABASE,'accounts':[
        {k:v for k,v in a.items() if k not in ('password','loginId')} for a in accounts],
        'funding':'Each newly created test player received 200000 nyang with an ADMIN_ADJUSTMENT ledger row, then bought 1000 chips through the real cashier API.',
        'story':'Only these four test accounts have completed story state and an avatar initialized through the profile API.',
        'existingUsersChanged':False}, ensure_ascii=False, indent=2), encoding='utf-8')
    print('Prepared four dedicated test accounts. Credentials are saved only in backend/.runtime/roulette-e2e-accounts.json.', flush=True)


def verify(minimum_rounds=1, require_positive=True):
    config = json.loads(ACCOUNTS.read_text(encoding='utf-8'))
    players = [Player(a) for a in config['accounts'] if a['role'].startswith('http')]
    report = {'passed':False, 'baseUrl':BASE, 'database':DATABASE, 'rounds':[], 'checks':[],
              'transport':'Real HTTP session/CSRF and authenticated WebSocket casino presence. Natural clock and random outcomes.',
              'startedAt':time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
    baseline_bet_rows = {p.account['playerId']: int(sql(
        f"SELECT count(*) FROM item_transactions WHERE player_id='{uuid.UUID(p.account['playerId'])}' AND reason_type='ROULETTE_WHEEL_BET';"))
        for p in players}
    try:
        for player in players:
            player.call('POST','/casino/roulette/wheel/presence',expect=403)
            player.enter()
            presence = player.call('POST','/casino/roulette/wheel/presence')
            if 'entrySnapshot' not in report:
                report['entrySnapshot'] = {key:presence[key] for key in ('serverNow','spinStartedAt','roundId')}
        report['checks'].append('outside_casino_presence_rejected')
        entry=report['entrySnapshot']
        report['initialBettingSeconds']=(datetime.fromisoformat(entry['spinStartedAt'].replace('Z','+00:00'))-
                                        datetime.fromisoformat(entry['serverNow'].replace('Z','+00:00'))).total_seconds()
        if minimum_rounds > 1:
            assert report['initialBettingSeconds'] == 15
        players[0].call('POST','/casino/roulette/wheel/seat',{'seatNo':1})
        players[1].call('POST','/casino/roulette/wheel/seat',{'seatNo':1},expect=409)
        players[1].call('POST','/casino/roulette/wheel/seat',{'seatNo':2})
        report['checks'].append('seat_conflict_rejected')
        seen = set()
        pulse_at = 0
        deadline = time.monotonic() + 600
        current = None
        while time.monotonic() < deadline:
            if time.monotonic() >= pulse_at:
                for player in players:
                    player.pulse()
                    player.call('POST','/casino/roulette/wheel/presence')
                pulse_at = time.monotonic() + 4
            snapshots = [p.call('GET','/casino/roulette/wheel') for p in players]
            first, second = snapshots
            if first['roundId'] != second['roundId']:
                time.sleep(.3)
                continue
            assert first['occupantCount'] >= 2
            if current is None and first['phase'] == second['phase'] == 'BETTING' and first['roundId'] not in seen:
                seen.add(first['roundId'])
                current = {'roundId':first['roundId'], 'roundNo':first['roundNo'],
                           'spinStartedAt':first['spinStartedAt'], 'before':[s['chipBalance'] for s in snapshots],
                           'wagers':[5,7]}
                for player, amount, before in zip(players,current['wagers'],current['before']):
                    body={'roundId':first['roundId'],'amount':amount}
                    key='live-' + first['roundId']
                    accepted=player.call('POST','/casino/roulette/wheel/bets',body,key)
                    replay=player.call('POST','/casino/roulette/wheel/bets',body,key)
                    assert accepted['chipBalance'] == replay['chipBalance'] == before-amount
                print(f'Natural round {first["roundNo"]}: accepted 5 and 7 chips; retry did not debit again.',flush=True)
            if current and first['phase'] == second['phase'] == 'SPINNING':
                assert first['segment'] == second['segment']
                assert first['spinStartedAt'] == second['spinStartedAt']
                current['sharedSpinSegment']=first['segment']
            settlements=[s.get('lastSettlement') for s in snapshots]
            if current and all(s and s['roundNo'] == current['roundNo'] for s in settlements):
                assert settlements[0]['segment'] == settlements[1]['segment']
                assert settlements[0]['multiplier'] == settlements[1]['multiplier']
                for before,wager,snapshot,settlement in zip(current['before'],current['wagers'],snapshots,settlements):
                    assert settlement['payout'] == wager*settlement['multiplier']
                    assert snapshot['chipBalance'] == before-wager+settlement['payout']
                current.update({'multiplier':settlements[0]['multiplier'],'segment':settlements[0]['segment'],
                                'payouts':[s['payout'] for s in settlements], 'after':[s['chipBalance'] for s in snapshots]})
                report['rounds'].append(current)
                print(f'Round {current["roundNo"]}: multiplier {current["multiplier"]}, actual payouts {current["payouts"]}.',flush=True)
                if len(report['rounds']) >= minimum_rounds and (not require_positive or any(r['multiplier'] > 0 for r in report['rounds'])):
                    report['passed']=True
                    break
                current=None
            time.sleep(.5)
        assert report['passed'], 'Required natural rounds did not complete within 10 minutes.'
        if minimum_rounds > 1:
            starts=[datetime.fromisoformat(r['spinStartedAt'].replace('Z','+00:00')) for r in report['rounds']]
            report['spinStartIntervalsSeconds']=[(b-a).total_seconds() for a,b in zip(starts,starts[1:])]
            assert all(interval == 15 for interval in report['spinStartIntervalsSeconds'])
            assert all('sharedSpinSegment' in r for r in report['rounds'])
            report['checks'].append('consecutive_natural_spin_starts_exactly_15_seconds')
        report['checks'] += ['same_round_and_segment','server_spin_timestamp_shared','retry_exactly_one_debit',
                             'wallet_matches_wager_and_multiplier']
        if any(r['multiplier'] > 0 for r in report['rounds']):
            report['checks'].append('positive_real_chip_payout')
    finally:
        for player in players:
            try:
                player.call('POST','/casino/roulette/wheel/leave')
            finally:
                player.close()
        ids=','.join("'"+str(uuid.UUID(p.account['playerId']))+"'" for p in players)
        report['ledger'] = json.loads(sql(f"""SELECT coalesce(json_agg(row_to_json(t)),'[]') FROM (
            SELECT p.id AS player_id,p.coin_balance,s.quantity AS chip_balance,
              (SELECT count(*) FROM coin_transactions c WHERE c.player_id=p.id AND c.reason_type='ADMIN_ADJUSTMENT') AS funding_rows,
              (SELECT count(*) FROM coin_transactions c WHERE c.player_id=p.id AND c.reason_type='CASINO_CHIP_BUY') AS cashier_rows,
              (SELECT count(*) FROM item_transactions t WHERE t.player_id=p.id AND t.reason_type='ROULETTE_WHEEL_BET') AS bet_rows,
              (SELECT count(*) FROM item_transactions t WHERE t.player_id=p.id AND t.reason_type='ROULETTE_WHEEL_PRIZE') AS prize_rows,
              (SELECT coalesce(sum(t.quantity_delta),0) FROM item_transactions t WHERE t.player_id=p.id AND t.item_definition_id=s.item_definition_id) AS item_ledger_net
            FROM players p JOIN inventory_stacks s ON s.player_id=p.id JOIN item_definitions d ON d.id=s.item_definition_id
            WHERE p.id IN ({ids}) AND d.code='CASINO_CHIP') t;"""))
        for row in report['ledger']:
            assert row['chip_balance'] == row['item_ledger_net']
            assert row['bet_rows']-baseline_bet_rows[row['player_id']] == len(report['rounds'])
        report['baselineBetRows']=baseline_bet_rows
        EVIDENCE.mkdir(parents=True,exist_ok=True)
        output='http-ws-cadence-15s.json' if minimum_rounds > 1 else 'http-ws-result.json'
        (EVIDENCE/output).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print('PASS: real two-player roulette and database ledgers verified.',flush=True)


if __name__ == '__main__':
    if sys.argv[1:] == ['setup']:
        setup()
    elif sys.argv[1:] == ['--cadence']:
        verify(minimum_rounds=2,require_positive=False)
    else:
        verify()

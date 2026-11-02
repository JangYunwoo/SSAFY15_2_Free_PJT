import json
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import requests
from verify_roulette_live import ACCOUNTS, BASE, DATABASE, ROOT, Player, sql

EVIDENCE = ROOT / 'docs/evidence/casino-slots-live'


def ledger(player_id):
    player_id = str(uuid.UUID(player_id))
    return json.loads(sql(f"""SELECT row_to_json(t) FROM (
        SELECT p.id AS player_id,p.coin_balance,s.quantity AS chip_balance,
          (SELECT count(*) FROM casino_chip_spins c WHERE c.player_id=p.id) AS spin_rows,
          (SELECT count(*) FROM item_transactions i WHERE i.player_id=p.id AND i.reason_type='CASINO_CHIP_SLOT_BET') AS bet_rows,
          (SELECT count(*) FROM item_transactions i WHERE i.player_id=p.id AND i.reason_type='CASINO_CHIP_SLOT_PRIZE') AS prize_rows,
          (SELECT coalesce(sum(i.quantity_delta),0) FROM item_transactions i WHERE i.player_id=p.id AND i.item_definition_id=s.item_definition_id) AS item_ledger_net,
          (SELECT count(*) FROM coin_transactions c JOIN casino_chip_spins x ON x.business_operation_id=c.business_operation_id WHERE x.player_id=p.id) AS slot_coin_rows
        FROM players p JOIN inventory_stacks s ON s.player_id=p.id
        JOIN item_definitions d ON d.id=s.item_definition_id
        WHERE p.id='{player_id}' AND d.code='CASINO_CHIP') t;"""))


def main():
    account=next(a for a in json.loads(ACCOUNTS.read_text(encoding='utf-8'))['accounts'] if a['role']=='http1')
    player=Player(account)
    duplicate=Player(account)
    report={'passed':False,'baseUrl':BASE,'database':DATABASE,'playerId':account['playerId'],
            'transport':'Real login sessions, CSRF, authenticated casino WebSocket, and PostgreSQL ledgers.',
            'outcome':'Natural production server draw; no forced reels or jackpot override.',
            'startedAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),'checks':[]}
    EVIDENCE.mkdir(parents=True,exist_ok=True)
    try:
        assert requests.get(BASE+'/api/v1/casino/slots',timeout=10).status_code==401
        player.call('GET','/casino/slots',expect=403)
        player.call('POST','/casino/slots/spins',key='outside-slot',expect=403)
        player.enter()
        initial=player.call('GET','/casino/slots')
        assert initial['wager']==1 and initial['jackpot']==100 and initial['currency']=='CASINO_CHIP'
        legacy=player.call('GET','/casino')
        assert legacy['wager']==100 and legacy['jackpot']==10000
        player.call('POST','/casino/slots/spins',expect=400)
        before=ledger(account['playerId'])
        key='live-slot-'+uuid.uuid4().hex
        with ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda client:client.call('POST','/casino/slots/spins',key=key,expect=201),[player,duplicate]))
        first=results[0]
        assert first==results[1]
        assert len(first['reels'])==3 and all(isinstance(n,int) and 0<=n<=9 for n in first['reels'])
        expected=100 if first['reels']==[7,7,7] else 0
        assert first['wager']==1 and first['payout']==expected
        assert first['chipBalance']==before['chip_balance']-1+expected
        fresh=Player(account)
        replay=fresh.call('POST','/casino/slots/spins',key=key,expect=201)
        assert replay==first
        status=fresh.call('GET','/casino/slots')
        assert status['lastSpin']==first
        assert status['chipBalance']==first['chipBalance']
        after=ledger(account['playerId'])
        assert after['spin_rows']-before['spin_rows']==1
        assert after['bet_rows']-before['bet_rows']==1
        assert after['prize_rows']-before['prize_rows']==(1 if expected else 0)
        assert after['coin_balance']==before['coin_balance']
        assert after['slot_coin_rows']==0
        assert after['chip_balance']==after['item_ledger_net']==first['chipBalance']
        report.update({'passed':True,'before':before,'spin':first,'after':after,
                       'liveJackpotObserved':expected>0,'checks':['anonymous_rejected','outside_casino_rejected',
                       'missing_key_rejected','economy_preserved_1_chip_and_100_chip_jackpot','legacy_nyang_status_preserved',
                       'concurrent_duplicate_debits_once','new_session_retry_recovers_exact_result','last_spin_matches_result',
                       'real_item_ledger_matches_balance','slot_does_not_write_coin_ledger']})
        print(f"PASS: natural reels {first['reels']}, wager 1, payout {expected}, chips {before['chip_balance']} -> {after['chip_balance']}; concurrent/reconnected retries debit once.",flush=True)
    finally:
        player.close()
        (EVIDENCE/'http-ws-result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')


if __name__=='__main__':
    main()

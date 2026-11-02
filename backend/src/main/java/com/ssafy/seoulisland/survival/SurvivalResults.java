package com.ssafy.seoulisland.survival;

import java.sql.Timestamp;
import java.time.*;
import java.time.temporal.TemporalAdjusters;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.mvp.QuestService;

/** Only server combat state can create a ranking or wallet reward. All teammates settle atomically. */
@Service
public class SurvivalResults {
    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final BusinessOperations operations;
    private final DailyGameRewardCap cap;
    /** 게임별 경험치 (정산과 같은 트랜잭션, 기여 못 한 참가자 0). 없으면 주지 않음. */
    private GameXpService gameXp;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    void gameXpService(GameXpService gameXp){this.gameXp=gameXp;}
    /** 시즌 랭킹 창 (period=season). 없으면(단위 테스트) 시즌 기간을 받지 않음. */
    private com.ssafy.seoulisland.game.season.GameSeasonStandings seasons;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    void seasonStandings(com.ssafy.seoulisland.game.season.GameSeasonStandings seasons){this.seasons=seasons;}
    record Participant(UUID id, boolean eligible, int active, int bosses, int revives) {}
    record Run(UUID id, String mode, List<Participant> players, int seconds, int kills, int bosses, Instant finished) {}
    public SurvivalResults(JdbcClient db, PlatformTransactionManager manager, BusinessOperations operations, DailyGameRewardCap cap) {
        this.db=db;this.tx=new TransactionTemplate(manager);this.operations=operations;this.cap=cap;
    }
    static int score(int seconds,int kills,int bosses){return Math.toIntExact((long)seconds+kills*2L+bosses*500L);}
    static boolean eligible(SurvivalMatch.Fighter p){return !p.left&&p.activeSeconds+1e-6>=30&&(p.damageDealt>0||p.revives>0);}
    static int timeCoins(int active){return active/30*10;}
    static Instant weekStart(Instant now){
        var day=now.atZone(ZoneId.of("Asia/Seoul")).minusHours(5).toLocalDate();
        return day.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).atTime(5,0).atZone(ZoneId.of("Asia/Seoul")).toInstant();
    }
    void settle(SurvivalMatch room){
        Run run;
        synchronized(room){
            if(!room.phase.equals("finished"))return;
            if(room.finalResult==null)room.finalResult=snapshot(room);
            run=room.finalResult;
        }
        tx.executeWithoutResult(status->record(run));
    }
    static Run snapshot(SurvivalMatch room){
        var players=room.players.values().stream().map(p->new Participant(p.id,eligible(p),(int)(p.activeSeconds+1e-6),p.qualifiedBossKills,p.revives)).sorted(Comparator.comparing(p->p.id().toString())).toList();
        return new Run(room.id,room.solo?"solo":"coop",players,(int)room.elapsed,room.players.values().stream().mapToInt(p->p.kills).sum(),room.bossKills,Instant.ofEpochMilli(room.finishedAt));
    }
    private void record(Run r){
        // A consistent lock order also serializes simultaneous games sharing any teammate.
        for(var p:r.players())db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p.id()).query(UUID.class).single();
        String team=r.players().stream().map(p->p.id().toString()).reduce((a,b)->a+","+b).orElse("");
        int points=score(r.seconds(),r.kills(),r.bosses());
        boolean ranked=!r.players().isEmpty()&&r.players().stream().allMatch(Participant::eligible);
        int added=db.sql("""
            INSERT INTO survival_runs(id,mode,participants,team_key,elapsed_seconds,kills,boss_kills,score,ranked,finished_at)
            VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING
            """).params(r.id(),r.mode(),r.players().size(),team,r.seconds(),r.kills(),r.bosses(),points,ranked,Timestamp.from(r.finished())).update();
        if(added==0)return;
        Instant now=Instant.now();
        for(var p:r.players()){
            int time=p.eligible()?timeCoins(p.active()):0,boss=p.eligible()?p.bosses()*50:0;
            int daily=0;
            if(p.eligible()&&p.active()>=60){
                daily=100*db.sql("INSERT INTO survival_daily_bonus(player_id,period_start,run_id) VALUES(?,?,?) ON CONFLICT DO NOTHING")
                    .params(p.id(),Timestamp.from(QuestService.periodStart(now)),r.id()).update();
            }
            int requested=Math.min(500,time+boss+daily);
            final int amount=requested;
            var paid=operations.execute(p.id(),"SURVIVAL_REWARD","survival:"+r.id(),r.id()+":"+amount,201,op->{
                int granted=(int)cap.clamp(p.id(),IncomeSource.SURVIVAL,amount,now);
                long balance=granted>0?db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                    .params(granted,p.id()).query(Long.class).single():db.sql("SELECT coin_balance FROM players WHERE id=?").param(p.id()).query(Long.class).single();
                if(granted>0)db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'GAME_REWARD',?,?)")
                    .params(UUID.randomUUID(),p.id(),granted,balance,r.id(),op).update();
                return Map.of("grantedCoins",granted,"coinBalance",balance);
            });
            db.sql("""
                INSERT INTO survival_run_players(run_id,player_id,eligible,active_seconds,boss_contributions,revives,time_coins,boss_coins,daily_bonus,requested_coins,awarded_coins)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)
                """).params(r.id(),p.id(),p.eligible(),p.active(),p.bosses(),p.revives(),time,boss,daily,requested,paid.body().path("grantedCoins").asInt()).update();
            if(gameXp!=null)gameXp.grant(GameXpService.survival(r.id(),p.id(),r.mode().equals("coop"),p.eligible(),p.active(),p.bosses(),points));
        }
    }
    public Map<String,Object> receipt(UUID run,UUID player){
        var rows=db.sql("""
            SELECT r.mode,r.participants,r.score,r.ranked,r.elapsed_seconds,p.* FROM survival_runs r
            JOIN survival_run_players p ON p.run_id=r.id WHERE r.id=? AND p.player_id=?
            """).params(run,player).query().listOfRows();
        if(rows.isEmpty())throw new ApiProblem(409,"SURVIVAL_RESULT_PENDING","결과를 저장 중이에요. 잠시 뒤 다시 확인해 주세요");
        var row=rows.getFirst();
        Map<String,Object> result=new LinkedHashMap<>();
        result.put("runId",run);result.put("mode",row.get("mode"));result.put("participants",row.get("participants"));
        result.put("score",row.get("score"));result.put("ranked",row.get("ranked"));result.put("eligible",row.get("eligible"));
        result.put("activeSeconds",row.get("active_seconds"));result.put("timeCoins",row.get("time_coins"));result.put("bossCoins",row.get("boss_coins"));result.put("dailyBonus",row.get("daily_bonus"));
        result.put("requestedCoins",row.get("requested_coins"));result.put("grantedCoins",row.get("awarded_coins"));
        result.put("coinBalance",db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single());
        result.put("dailyCap",cap.cap());result.put("dailyEarned",cap.earnedToday(player,Instant.now()));
        return result;
    }
    public Map<String,Object> rankings(UUID player,String mode,int participants,String period){
        SurvivalMatch.require(Set.of("solo","coop").contains(mode),"랭킹 모드를 확인해 주세요");
        SurvivalMatch.require(Set.of("weekly","all").contains(period)||(period.equals("season")&&seasons!=null),"랭킹 기간을 확인해 주세요");
        int count=mode.equals("solo")?1:participants;
        SurvivalMatch.require(count>=1&&count<=6&&(mode.equals("solo")||count>=2),"멀티 인원은 2~6명이에요");
        var season=period.equals("season")?seasons.current():null;
        Instant start=season!=null?season.startsAt():period.equals("weekly")?weekStart(Instant.now()):Instant.EPOCH;
        Instant end=season!=null?season.endsAt():Instant.parse("9999-01-01T00:00:00Z");
        // Each roster appears once, with its best run. Solo is a one-person roster.
        String query="""
            WITH best AS (
              SELECT r.*,row_number() OVER(PARTITION BY team_key ORDER BY score DESC,finished_at,id) AS attempt
              FROM survival_runs r WHERE ranked AND mode=? AND participants=? AND finished_at>=? AND finished_at<?
            ), standings AS (
              SELECT b.*,row_number() OVER(ORDER BY score DESC,finished_at,id) AS rank FROM best b WHERE attempt=1
            ) SELECT s.id,s.rank,s.score,s.elapsed_seconds,s.kills,s.boss_kills,
              (SELECT string_agg(p.nickname,' · ' ORDER BY p.id) FROM survival_run_players sp JOIN players p ON p.id=sp.player_id WHERE sp.run_id=s.id) AS nickname,
              EXISTS(SELECT 1 FROM survival_run_players sp WHERE sp.run_id=s.id AND sp.player_id=?) AS mine
            FROM standings s
            """;
        var rows=db.sql(query+" WHERE rank<=50 OR EXISTS(SELECT 1 FROM survival_run_players sp WHERE sp.run_id=s.id AND sp.player_id=?) ORDER BY rank")
            .params(mode,count,Timestamp.from(start),Timestamp.from(end),player,player).query().listOfRows();
        List<Map<String,Object>> items=new ArrayList<>();Map<String,Object> mine=null;
        for(var row:rows){
            var item=new LinkedHashMap<String,Object>();item.put("id",row.get("id"));item.put("rank",row.get("rank"));item.put("score",row.get("score"));item.put("seconds",row.get("elapsed_seconds"));item.put("kills",row.get("kills"));item.put("bosses",row.get("boss_kills"));item.put("nickname",row.get("nickname"));item.put("mine",row.get("mine"));
            if(Boolean.TRUE.equals(row.get("mine"))&&mine==null)mine=item;
            if(((Number)row.get("rank")).intValue()<=50)items.add(item);
        }
        Map<String,Object> result=new LinkedHashMap<>();result.put("items",items);result.put("me",mine);result.put("periodStart",start);if(season!=null){result.put("season",season.id());result.put("periodEnd",season.endsAt());}result.put("mode",mode);result.put("participants",count);result.put("dailyCap",cap.cap());return result;
    }
}

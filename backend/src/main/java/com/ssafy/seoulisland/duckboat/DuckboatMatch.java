package com.ssafy.seoulisland.duckboat;

import java.util.*;
import tools.jackson.databind.JsonNode;

/**
 * 오리배 멀티 레이스 방 하나 (서버가 정본). 화면은 페달(tap)·방향(steer)만 보내고 배 위치·충돌·순위는 여기서 계산.
 *  대기: 두 번째 사람이 들어오면 fillSeconds 타이머, 다 차면 fullSeconds 뒤 출발, 방장은 언제든 시작 (혼자면 봇이랑)
 *  경기: 빈자리는 봇 · 끊긴 사람은 reconnectSeconds 뒤 봇이 이어 달림 · 나가면 바로 봇
 *  결과: 순위는 봇 포함 6척 기준 · 코인은 사람 minHumans 명 이상으로 시작한 판에서 끝까지 직접 달린 사람 1~3등만
 */
final class DuckboatMatch {
    static final JsonNode RULES=DuckboatRace.RULES, ROOM=RULES.path("room"), REWARDS=RULES.path("rewards");
    static final int MAX_TAPS=RULES.path("maxTapsPerSecond").asInt();
    final UUID id=UUID.randomUUID(); final String name; final int capacity; final long created; final Random random;
    final Map<UUID,Player> players=new LinkedHashMap<>();
    UUID host; String phase="waiting"; long fillAt,startsAt,endsAt,finishedAt,lastTick; int seed,humansAtStart,rosterVersion,eventId;
    DuckboatRace race; List<Map<String,Object>> results=List.of(); boolean settled; // settled: 결과 저장·보상을 한 번 했는지 (DuckboatResults)
    /** 아이템 · 충돌 소식 (화면이 '물벼락!' · '비둘기 습격!' 같은 말풍선을 서버 기준으로 띄움) — 최근 FEED 개만, id 는 계속 늘어남. */
    static final int FEED=24; static final Set<String> FEED_TYPES=Set.of("pickup","curse","splash","pigeon","squash","dive","rocket","banana","giant","slip","fake","ship","tow");
    final ArrayDeque<Map<String,Object>> feed=new ArrayDeque<>(); long feedId;
    static final class Player {
        final UUID id; final String name; final JsonNode look;
        String socket; boolean left,bot; int boat=-1; long detachedAt,seq=-1; final ArrayDeque<Long> recent=new ArrayDeque<>();
        Player(UUID id,String name,JsonNode look,long now){this.id=id;this.name=name;this.look=look;detachedAt=now;}
    }
    DuckboatMatch(String name,int capacity,long now,Random random){this.name=name;this.capacity=capacity;created=lastTick=now;this.random=random;}
    static void require(boolean yes,String message){if(!yes)throw new IllegalArgumentException(message);}
    Player member(UUID id){Player p=players.get(id);require(p!=null&&!p.left,"먼저 오리배 방에 참가해 주세요");return p;}
    List<Player> active(){return players.values().stream().filter(p->!p.left).toList();}

    // ---------- 대기실 ----------
    synchronized void join(UUID id,String name,JsonNode look,long now){
        require(phase.equals("waiting"),"이미 출발한 레이스에는 참가할 수 없어요");require(active().size()<capacity,"오리배 방이 가득 찼어요");
        players.put(id,new Player(id,name,look,now));if(host==null)host=id;roster(now);
    }
    /** 사람 수가 바뀔 때: 2명이 되면 타이머 시작 (뒤에 더 와도 처음부터 다시 돌지 않음) · 다 차면 곧 출발 · 1명 이하면 타이머 멈춤. */
    void roster(long now){
        rosterVersion++;if(!phase.equals("waiting"))return;int n=active().size();
        if(n<2){fillAt=0;return;}
        if(fillAt==0)fillAt=now+ROOM.path("fillSeconds").asLong()*1000;
        if(n>=capacity)fillAt=Math.min(fillAt,now+ROOM.path("fullSeconds").asLong()*1000);
    }
    synchronized void start(UUID id,long now){require(id.equals(host),"방장만 출발시킬 수 있어요");require(phase.equals("waiting"),"이미 출발한 레이스예요");begin(now);}
    void begin(long now){
        List<Player> list=active();int h=list.size();if(h==0)return;
        for(int i=0;i<h;i++)list.get(i).boat=i;
        seed=random.nextInt(1_000_000);race=new DuckboatRace(seed,DuckboatRace.MAX_BOATS,h);humansAtStart=h;
        phase="countdown";fillAt=0;startsAt=now+RULES.path("countdown").asLong()*1000;endsAt=startsAt+RULES.path("duration").asLong()*1000;lastTick=startsAt;eventId++;
    }

    // ---------- 연결 ----------
    synchronized String attach(UUID id,String socket,long now){Player p=member(id);String old=p.socket;p.socket=socket;p.detachedAt=0;p.seq=-1;p.recent.clear();return old;}
    synchronized void detach(UUID id,String socket,long now){Player p=players.get(id);if(p!=null&&Objects.equals(p.socket,socket)){p.socket=null;p.detachedAt=now;if(race!=null&&p.boat>=0&&!p.bot)race.steer(p.boat,0);}}
    synchronized void leave(UUID id,long now){
        Player p=players.get(id);if(p==null||p.left)return;p.left=true;p.socket=null;botTakesOver(p);
        if(id.equals(host))host=active().stream().map(q->q.id).findFirst().orElse(null);
        roster(now);
        if(!phase.equals("waiting")&&!phase.equals("finished")&&players.values().stream().noneMatch(q->!q.left&&!q.bot))finish(now);
    }
    void botTakesOver(Player p){if(race!=null&&p.boat>=0&&!p.bot){race.toBot(p.boat);p.bot=true;}}

    // ---------- 조종 (경기 중 · 내 배 · 결승 전) ----------
    /** 페달 한 번. seq 가 늘어나야 하고 (다시 보낸 것 무시), 1초에 MAX_TAPS 번 넘게는 버림 (매크로). */
    synchronized boolean tap(UUID id,long seq,long now){return tap(id,seq,0,now);}
    /** foot: 0 = 한 키, 1 = 왼발, 2 = 오른발 (리듬 콤보는 서버가 받은 시각으로 셈). */
    synchronized boolean tap(UUID id,long seq,int foot,long now){
        Player p=member(id);if(!phase.equals("playing")||p.boat<0||p.bot||p.socket==null||seq<=p.seq)return false;p.seq=seq;
        while(!p.recent.isEmpty()&&now-p.recent.peekFirst()>=1000)p.recent.pollFirst();
        if(p.recent.size()>=MAX_TAPS)return false;
        p.recent.addLast(now);return race.tap(p.boat,foot);
    }
    /** 들고 있는 아이템 쓰기 — 물대포 · 잠수 · 로켓 · 바나나 · 비둘기 · 대왕 오리 (가진 것만 · 경기 중 · 내 배). */
    synchronized boolean use(UUID id){Player p=member(id);return phase.equals("playing")&&p.boat>=0&&!p.bot&&p.socket!=null&&race.useItem(p.boat);}
    synchronized void steer(UUID id,int dir){Player p=member(id);if(phase.equals("playing")&&p.boat>=0&&!p.bot)race.steer(p.boat,dir);}

    // ---------- 진행 ----------
    synchronized void tick(long now){
        if(phase.equals("waiting")){
            for(Player p:List.copyOf(players.values()))if(!p.left&&p.socket==null&&now-p.detachedAt>ROOM.path("waitingLeaveSeconds").asLong()*1000)leave(p.id,now);
            if(fillAt>0&&now>=fillAt)begin(now);
            lastTick=now;return;
        }
        if(phase.equals("finished"))return;
        for(Player p:players.values())if(!p.left&&p.socket==null&&now-p.detachedAt>ROOM.path("reconnectSeconds").asLong()*1000)botTakesOver(p);
        if(now<startsAt)return;
        if(phase.equals("countdown")){phase="playing";lastTick=startsAt;eventId++;}
        double dt=Math.min(1.0,Math.max(0,(now-lastTick)/1000.0));lastTick=now;
        race.advance(dt,240);
        for(DuckboatRace.Event e:race.events)if(FEED_TYPES.contains(e.type())){feed.addLast(Map.of("id",++feedId,"type",e.type(),"i",e.boat(),"v",e.value()));if(feed.size()>FEED)feed.pollFirst();}
        race.events.clear();
        if(race.allDone()||now>=endsAt)finish(now);
    }
    void finish(long now){
        if(phase.equals("finished"))return;
        phase="finished";finishedAt=now;eventId++;
        if(race==null){results=List.of();return;}
        int[] ranks=race.liveRanks();boolean paid=humansAtStart>=REWARDS.path("minHumans").asInt();JsonNode coins=REWARDS.path("coins");
        List<Map<String,Object>> out=new ArrayList<>();
        for(Player p:players.values()){
            if(p.boat<0)continue;DuckboatRace.Boat b=race.boats.get(p.boat);int rank=ranks[p.boat];
            boolean earned=paid&&b.done&&!p.bot&&!p.left&&rank<=coins.size();
            Map<String,Object> row=new LinkedHashMap<>();row.put("player",p.id);row.put("name",p.name);row.put("boat",p.boat);row.put("rank",rank);row.put("finished",b.done);row.put("time",b.done?b.finishT:null);row.put("bot",p.bot);row.put("coins",earned?coins.get(rank-1).asLong():0L);
            out.add(row);
        }
        out.sort(Comparator.comparingInt(r->(int)r.get("rank")));results=List.copyOf(out);
    }

    // ---------- 화면에 내려 줄 것 ----------
    synchronized Map<String,Object> summary(){return Map.of("id",id,"name",name,"capacity",capacity,"count",active().size(),"phase",phase);}
    synchronized Map<String,Object> view(UUID who,long now,boolean full){
        member(who);Map<String,Object> r=new LinkedHashMap<>(summary());
        r.put("you",who);r.put("host",host);r.put("rosterVersion",rosterVersion);r.put("eventId",eventId);
        r.put("fillIn",phase.equals("waiting")&&fillAt>0?Math.max(0,(fillAt-now)/1000.0):null);
        r.put("countdown",phase.equals("countdown")?Math.max(0,(startsAt-now)/1000.0):0);
        r.put("remaining",phase.equals("waiting")?RULES.path("duration").asDouble():Math.max(0,(endsAt-Math.max(startsAt,now))/1000.0));
        r.put("seed",race==null?null:seed);r.put("t",race==null?0:race.t);
        r.put("players",players.values().stream().filter(p->!p.left||p.boat>=0).map(p->{Map<String,Object> row=new LinkedHashMap<>();row.put("id",p.id);row.put("name",p.name);row.put("boat",p.boat);row.put("connected",p.socket!=null);row.put("bot",p.bot);row.put("left",p.left);if(full)row.put("look",p.look);return row;}).toList());
        if(race!=null)r.put("boats",race.boats.stream().map(b->{Map<String,Object> row=new LinkedHashMap<>();row.put("i",b.i);row.put("x",b.x);row.put("z",b.z);row.put("v",b.v);row.put("steer",b.steer);row.put("bump",b.bump);row.put("boost",b.boost);row.put("item",b.item);row.put("combo",b.combo);row.put("done",b.done);row.put("rank",b.rank);row.put("human",b.human);
            row.put("dive",b.dive);row.put("giant",b.giant);row.put("curse",b.curse);row.put("spin",b.spin);row.put("peck",b.peck);row.put("tow",b.tow);return row;}).toList());
        if(race!=null){r.put("drops",race.drops.stream().map(d->List.of(d.x(),d.z())).toList());r.put("feed",List.copyOf(feed));}
        if(phase.equals("finished"))r.put("results",results);
        return r;
    }
}

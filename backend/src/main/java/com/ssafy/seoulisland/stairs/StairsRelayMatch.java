package com.ssafy.seoulisland.stairs;

import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 63빌딩 무한의 계단 팀 이어달리기 방 하나 (서버가 정본 · shared/stairs-relay.json).
 *  두 팀(0 · 1)이 같은 계단(seed)으로 63층까지 이어달리기 — 팀당 2명이면 32 + 31층, 3명이면 21층씩 바통.
 *  화면은 "한 칸 올랐음"(step) 만 보냄 (방향 맞추기 · 미끄러짐은 화면이 판정 · 서버는 차례 · 빠르기만 확인).
 *  빈 구간은 봇이 달림 · 끊긴 사람은 reconnectSeconds 뒤 봇이 이어 달림 · 나가면 바로 봇.
 *  먼저 63층에 닿은 팀이 이김 · 진 팀은 graceSeconds 더 달리고 끝 · duration 이 지나면 높이 오른 팀이 이김.
 *  보상: 사람 minHumans 명 이상으로 시작한 판에서 끝까지 직접 달린 사람만 (이긴 팀 win · 진 팀 lose).
 */
final class StairsRelayMatch {
    static final JsonNode RULES;
    static {try(var in=StairsRelayMatch.class.getResourceAsStream("/stairs-relay.json")){RULES=JsonMapper.builder().build().readTree(in);}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    static final JsonNode ROOM=RULES.path("room"), REWARDS=RULES.path("rewards"), BOT=RULES.path("bot");
    static final int TOP=RULES.path("top").asInt(), MAX_STEPS=RULES.path("maxStepsPerSecond").asInt();

    final UUID id=UUID.randomUUID(); final String name; final int size, capacity; final long created; final Random random;
    final Map<UUID,Player> players=new LinkedHashMap<>();
    final int[] legEnds; // 구간 끝 층 (누적) · 3명: 21 · 42 · 63
    final Team[] teams={new Team(),new Team()};
    UUID host; String phase="waiting"; long fillAt,startsAt,endsAt,finishedAt,firstDoneAt,lastTick; int seed,humansAtStart,rosterVersion,eventId,winner=-1;
    /** 초대한 AI 주민이 경기방에 도착할 때까지 기다리는 시간 (4-1 사용자 결정: 3분). 못 오면 이유를 보이고 다른 주민을 고를 수 있다. */
    static final long INVITE_WAIT_MS=180_000;
    /** 초대한 AI 주민 한 자리: 오는 중(COMING) → 도착(방 안) / 못 옴(FAILED + 이유). withOwner: 초대한 사람과 대화(동행) 중이던 주민. */
    static final class Seat {
        final UUID agent; final String name; final long fence, deadline; final boolean withOwner;
        String state="COMING", reason, note;
        Seat(UUID agent,String name,long fence,long deadline,boolean withOwner){this.agent=agent;this.name=name;this.fence=fence;this.deadline=deadline;this.withOwner=withOwner;}
        boolean failed(){return "FAILED".equals(state);}
    }
    /** 사람 한 명 + 초대한 AI 주민 세 명의 2:2 (봇으로 채우지 않음). 못 온 자리는 이유를 남기고 다른 주민으로 바꿀 수 있다. */
    static final class Cohort {
        final UUID owner; final String ownerConnection; UUID request; final Map<UUID,Seat> seats=new LinkedHashMap<>();
        Cohort(UUID owner,UUID request,String ownerConnection){this.owner=owner;this.request=request;this.ownerConnection=ownerConnection;}
        /** 테스트 · 옛 모양: 세 주민을 한 마감으로 */
        Cohort(UUID owner,UUID request,Map<UUID,Long> agents,String ownerConnection,long deadline){
            this(owner,request,ownerConnection);agents.forEach((id,fence)->seats.put(id,new Seat(id,id.toString(),fence,deadline,false)));
        }
        UUID owner(){return owner;} UUID request(){return request;} String ownerConnection(){return ownerConnection;}
        /** 아직 유효한 (못 옴이 아닌) 자리의 주민 → 초대할 때의 접속 번호 */
        Map<UUID,Long> agents(){Map<UUID,Long> out=new LinkedHashMap<>();seats.values().forEach(x->{if(!x.failed())out.put(x.agent,x.fence);});return out;}
        Seat seat(UUID agent){return seats.get(agent);}
        long deadline(UUID agent){Seat x=seats.get(agent);return x==null?0:x.deadline;}
    }
    Cohort cohort;String cohortFailure;long cohortTouched;
    boolean arrived(UUID id){Player p=players.get(id);return p!=null&&!p.left;}
    boolean cohortReady(){
        if(cohort==null)return true;
        var open=cohort.agents().keySet();
        return cohortFailure==null && open.size()==3 && active().size()==4 && open.stream().allMatch(this::arrived)
                && active().stream().allMatch(p->p.socket!=null && !p.bot && (p.id.equals(cohort.owner()) || open.contains(p.id)));
    }
    /** 한 주민이 못 옴: 이유를 남기고 (방은 그대로) 사람이 다른 주민을 고를 수 있게 */
    synchronized void failSeat(UUID agent,String reason){
        Seat x=cohort==null?null:cohort.seat(agent);if(x==null||x.failed()||!phase.equals("waiting"))return;
        x.state="FAILED";x.reason=reason;rosterVersion++;eventId++;
    }
    List<Map<String,Object>> results=List.of(); boolean settled; // settled: 보상을 한 번 줬는지 (StairsRelayResults)

    static final class Player {
        final UUID id; final String name; final JsonNode look; int team, leg=-1; long joinedAt;
        String socket; boolean left,bot,agent; int acceptedSteps; long detachedAt,seq=-1; final ArrayDeque<Long> recent=new ArrayDeque<>();
        Player(UUID id,String name,JsonNode look,int team,long now){this.id=id;this.name=name;this.look=look;this.team=team;joinedAt=detachedAt=now;}
    }
    /** 팀 진행: floor = 지금 층 · leg = 지금 달리는 구간 · batonUntil 까지는 다음 주자가 바통을 받는 중 · 봇 주자는 nextBotAt 마다 한 칸 */
    static final class Team {
        int floor, leg; boolean done; long batonUntil, nextBotAt, doneAt; double finishT; int slips;
    }

    StairsRelayMatch(String name,int size,long now,Random random){
        require(size==2||size==3,"2:2 또는 3:3 만 가능해요");
        this.name=name;this.size=size;this.capacity=size*2;created=lastTick=now;this.random=random;
        JsonNode legs=RULES.path("legs").path(String.valueOf(size));legEnds=new int[size];int sum=0;
        for(int i=0;i<size;i++){sum+=legs.get(i).asInt();legEnds[i]=sum;}
        require(sum==TOP,"구간 합이 63층이 아니에요");
    }
    static void require(boolean yes,String message){if(!yes)throw new IllegalArgumentException(message);}
    Player member(UUID id){Player p=players.get(id);require(p!=null&&!p.left,"먼저 계단 이어달리기 방에 참가해 주세요");return p;}
    List<Player> active(){return players.values().stream().filter(p->!p.left).toList();}
    List<Player> team(int t){return active().stream().filter(p->p.team==t).toList();}
    int legStart(int leg){return leg==0?0:legEnds[leg-1];}

    // ---------- 대기실 ----------
    /** team: 0 · 1 고르기 (자리가 없으면 다른 팀) · -1 이면 사람이 적은 팀 */
    synchronized void join(UUID id,String name,JsonNode look,int team,long now){
        require(phase.equals("waiting"),"이미 출발한 판에는 참가할 수 없어요");require(active().size()<capacity,"방이 가득 찼어요");
        players.put(id,new Player(id,name,look,pickTeam(team),now));if(host==null)host=id;roster(now);
    }
    /** A scripted companion is visible in the lobby but uses the same server bot pacing as an empty seat. */
    synchronized void joinScriptedAgent(UUID id,String name,long now){
        if(players.containsKey(id) && !players.get(id).left)return;
        require(phase.equals("waiting"),"이미 출발한 방이에요");require(active().size()<capacity,"방이 가득 찼어요");
        Player p=new Player(id,name,null,pickTeam(-1),now);p.bot=true;p.agent=true;p.socket="scripted";
        players.put(id,p);roster(now);
    }
    int pickTeam(int want){
        int a=team(0).size(),b=team(1).size();
        if(want==0&&a<size)return 0;
        if(want==1&&b<size)return 1;
        return a<=b?(a<size?0:1):(b<size?1:0);
    }
    /** 대기실에서 다른 팀으로 (자리가 있을 때만) */
    synchronized void switchTeam(UUID id,long now){
        Player p=member(id);require(phase.equals("waiting"),"출발한 뒤에는 팀을 바꿀 수 없어요");
        int other=1-p.team;require(team(other).size()<size,"그 팀은 자리가 없어요");p.team=other;roster(now);
    }
    /** 사람 수가 바뀔 때: 2명이 되면 타이머 시작 · 다 차면 곧 출발 · 1명 이하면 멈춤 (오리배와 같음) */
    void roster(long now){
        rosterVersion++;if(!phase.equals("waiting"))return;int n=active().size();
        if(n<2){fillAt=0;return;}
        if(fillAt==0)fillAt=now+ROOM.path("fillSeconds").asLong()*1000;
        if(n>=capacity)fillAt=Math.min(fillAt,now+ROOM.path("fullSeconds").asLong()*1000);
    }
    synchronized void start(UUID id,long now){require(id.equals(host),"방장만 출발시킬 수 있어요");require(phase.equals("waiting"),"이미 출발한 판이에요");begin(now);}
    /** 출발: 팀마다 들어온 순서대로 1구간 · 2구간 · 3구간 (남는 구간은 봇) */
    void begin(long now){
        require(cohort==null || cohortFailure==null,"AI 주민 초대가 끝났어요");
        require(cohortReady(),"초대한 AI 주민 세 명이 다 오면 출발해요");
        List<Player> list=active();if(list.isEmpty())return;
        for(int t=0;t<2;t++){List<Player> mates=new ArrayList<>(team(t));mates.sort(Comparator.comparingLong(p->p.joinedAt));for(int i=0;i<mates.size();i++)mates.get(i).leg=i;}
        humansAtStart=list.size();seed=random.nextInt(1_000_000);
        phase="countdown";fillAt=0;startsAt=now+RULES.path("countdown").asLong()*1000;endsAt=startsAt+RULES.path("duration").asLong()*1000;lastTick=startsAt;eventId++;
        for(Team tm:teams){tm.nextBotAt=startsAt+botDelay();}
    }

    // ---------- 연결 ----------
    synchronized String attach(UUID id,String socket,long now){Player p=member(id);String old=p.socket;p.socket=socket;p.detachedAt=0;p.seq=-1;p.recent.clear();return old;}
    synchronized void detach(UUID id,String socket,long now){Player p=players.get(id);if(p!=null&&Objects.equals(p.socket,socket)){p.socket=null;p.detachedAt=now;}}
    synchronized void leave(UUID id,long now){
        Player p=players.get(id);if(p==null||p.left)return;p.left=true;p.socket=null;if(p.leg>=0)p.bot=true;
        if(cohort!=null && !phase.equals("finished")){
            if(id.equals(cohort.owner()))cohortFailure="초대한 사람이 나갔어요";
            else if(cohort.seat(id)!=null && phase.equals("waiting"))failSeat(id,"경기방에서 나갔어요");
            else if(cohort.seat(id)!=null && !cohort.seat(id).failed() || !phase.equals("waiting"))cohortFailure="공동 경기 참가자가 나갔어요";
        }
        if(id.equals(host))host=active().stream().map(q->q.id).findFirst().orElse(null);
        roster(now);
        if(!phase.equals("waiting")&&!phase.equals("finished")&&players.values().stream().noneMatch(q->!q.left&&!q.bot))finish(now);
    }

    // ---------- 달리기 ----------
    /** 지금 이 팀 구간을 달리는 사람 (봇 구간이면 null) */
    Player runner(int t){int leg=teams[t].leg;return players.values().stream().filter(p->p.team==t&&p.leg==leg&&!p.bot).findFirst().orElse(null);}
    /**
     * 한 칸 올랐음. 내 팀 · 내 구간 · 바통을 받은 뒤 · seq 가 늘어야 하고 (다시 보낸 것 무시) · 1초에 MAX_STEPS 번 넘게는 버림 (매크로).
     * 화면이 방향을 틀리면 보내지 않음 (미끄러짐은 화면에서 0.5초 휘청).
     */
    synchronized boolean step(UUID id,long seq,long now){
        Player p=member(id);if(!phase.equals("playing")||p.bot||p.socket==null||p.leg<0||seq<=p.seq)return false;
        Team tm=teams[p.team];if(tm.done||tm.leg!=p.leg||now<tm.batonUntil)return false;
        p.seq=seq;
        while(!p.recent.isEmpty()&&now-p.recent.peekFirst()>=1000)p.recent.pollFirst();
        if(p.recent.size()>=MAX_STEPS)return false;
        p.recent.addLast(now);p.acceptedSteps++;advance(p.team,now);return true;
    }
    void advance(int t,long now){
        Team tm=teams[t];if(tm.done)return;tm.floor++;
        if(tm.floor>=TOP){tm.floor=TOP;tm.done=true;tm.doneAt=now;tm.finishT=(now-startsAt)/1000.0;if(firstDoneAt==0){firstDoneAt=now;winner=t;}eventId++;return;}
        if(tm.floor>=legEnds[tm.leg]){tm.leg++;tm.batonUntil=now+(long)(RULES.path("batonSeconds").asDouble()*1000);tm.nextBotAt=tm.batonUntil+botDelay();eventId++;}
    }
    long botDelay(){double a=BOT.path("stepMin").asDouble(),b=BOT.path("stepMax").asDouble();return (long)((a+random.nextDouble()*(b-a))*1000);}

    // ---------- 진행 ----------
    synchronized void tick(long now){
        if(phase.equals("waiting")){
            if(cohort!=null){
                if(cohortFailure!=null)return;
                for(Seat x:cohort.seats.values())if(!x.failed() && !arrived(x.agent) && now>x.deadline)
                    failSeat(x.agent,"3분 안에 도착하지 못했어요"+(x.note==null?"":" ("+x.note+")"));
            }
            for(Player p:List.copyOf(players.values()))if(!p.left&&p.socket==null&&now-p.detachedAt>ROOM.path("waitingLeaveSeconds").asLong()*1000)leave(p.id,now);
            if(fillAt>0&&now>=fillAt&&cohortReady())begin(now);
            lastTick=now;return;
        }
        if(phase.equals("finished"))return;
        for(Player p:players.values())if(!p.left&&!p.bot&&p.leg>=0&&p.socket==null&&now-p.detachedAt>ROOM.path("reconnectSeconds").asLong()*1000)p.bot=true;
        if(now<startsAt)return;
        if(phase.equals("countdown")){phase="playing";eventId++;}
        lastTick=now;
        // 봇 구간: 정해진 빠르기로 한 칸씩 · 가끔 미끄러져 쉼 (한 tick 에 밀린 만큼 여러 칸)
        for(int t=0;t<2;t++){
            Team tm=teams[t];
            for(int guard=0;guard<8&&!tm.done&&runner(t)==null&&now>=tm.batonUntil&&now>=tm.nextBotAt;guard++){
                long at=tm.nextBotAt;
                if(random.nextDouble()<BOT.path("slipChance").asDouble()){tm.slips++;tm.nextBotAt=at+(long)(BOT.path("slipSeconds").asDouble()*1000)+botDelay();continue;}
                advance(t,at);if(!tm.done&&now<tm.batonUntil)break;tm.nextBotAt=Math.max(tm.nextBotAt,at+botDelay());
            }
        }
        boolean bothDone=teams[0].done&&teams[1].done;
        if(bothDone||firstDoneAt>0&&now-firstDoneAt>=RULES.path("graceSeconds").asLong()*1000||now>=endsAt)finish(now);
    }
    void finish(long now){
        if(phase.equals("finished"))return;
        phase="finished";finishedAt=now;eventId++;
        if(winner<0)winner=teams[0].floor==teams[1].floor?-1:teams[0].floor>teams[1].floor?0:1; // 시간이 다 되면 높이 오른 팀 (같으면 무승부)
        boolean paid=humansAtStart>=REWARDS.path("minHumans").asInt();
        List<Map<String,Object>> out=new ArrayList<>();
        for(Player p:players.values()){
            if(p.leg<0)continue;boolean won=p.team==winner,earned=paid&&!p.bot&&!p.left;
            Map<String,Object> row=new LinkedHashMap<>();row.put("player",p.id);row.put("name",p.name);row.put("team",p.team);row.put("leg",p.leg);row.put("won",won);row.put("bot",p.bot);row.put("agent",p.agent);row.put("acceptedSteps",p.acceptedSteps);
            row.put("coins",earned?(won?REWARDS.path("win").asLong():REWARDS.path("lose").asLong()):0L);out.add(row);
        }
        results=List.copyOf(out);
    }

    // ---------- 화면에 내려 줄 것 ----------
    synchronized Map<String,Object> summary(){return Map.of("id",id,"name",name,"size",size,"capacity",capacity,"count",active().size(),"phase",phase,"teams",List.of(team(0).size(),team(1).size()));}
    synchronized Map<String,Object> view(UUID who,long now,boolean full){
        member(who);Map<String,Object> r=new LinkedHashMap<>(summary());
        if(cohort!=null){
            Map<String,Object> c=new LinkedHashMap<>();c.put("owner",cohort.owner());c.put("agents",cohort.agents().keySet());c.put("ready",cohortReady());c.put("requestId",cohort.request());
            c.put("waitSeconds",INVITE_WAIT_MS/1000);
            c.put("seats",cohort.seats.values().stream().map(x->{Map<String,Object> row=new LinkedHashMap<>();row.put("playerId",x.agent);row.put("name",x.name);
                row.put("state",x.failed()?"FAILED":arrived(x.agent)?"ARRIVED":"COMING");row.put("reason",x.reason);row.put("note",x.note);row.put("withOwner",x.withOwner);
                row.put("remaining",x.failed()||arrived(x.agent)?0:Math.max(0,(x.deadline-now)/1000.0));return row;}).toList());
            r.put("cohort",c);
        }
        r.put("you",who);r.put("host",host);r.put("rosterVersion",rosterVersion);r.put("eventId",eventId);
        r.put("fillIn",phase.equals("waiting")&&fillAt>0?Math.max(0,(fillAt-now)/1000.0):null);
        r.put("countdown",phase.equals("countdown")?Math.max(0,(startsAt-now)/1000.0):0);
        r.put("remaining",phase.equals("waiting")?RULES.path("duration").asDouble():Math.max(0,(endsAt-Math.max(startsAt,now))/1000.0));
        r.put("elapsed",phase.equals("playing")||phase.equals("finished")?Math.max(0,((phase.equals("finished")?finishedAt:now)-startsAt)/1000.0):0);
        r.put("seed",phase.equals("waiting")?null:seed);r.put("legs",Arrays.stream(legEnds).boxed().toList());
        r.put("players",players.values().stream().filter(p->!p.left||p.leg>=0).map(p->{Map<String,Object> row=new LinkedHashMap<>();row.put("id",p.id);row.put("name",p.name);row.put("team",p.team);row.put("leg",p.leg);row.put("connected",p.socket!=null);row.put("bot",p.bot);row.put("agent",p.agent);row.put("acceptedSteps",p.acceptedSteps);row.put("left",p.left);if(full)row.put("look",p.look);return row;}).toList());
        r.put("race",Arrays.stream(teams).map(tm->{Map<String,Object> row=new LinkedHashMap<>();row.put("floor",tm.floor);row.put("leg",tm.leg);row.put("done",tm.done);row.put("time",tm.done?tm.finishT:null);row.put("baton",Math.max(0,(tm.batonUntil-now)/1000.0));return row;}).toList());
        if(phase.equals("finished")){r.put("winner",winner);r.put("results",results);}
        return r;
    }
}

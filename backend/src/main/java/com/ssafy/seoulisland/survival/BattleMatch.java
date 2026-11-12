package com.ssafy.seoulisland.survival;

import java.text.Normalizer;
import java.util.*;
import tools.jackson.databind.JsonNode;

/** Authoritative, fixed-step battle simulation. No cosmetic pixel or anchor participates in combat. */
final class BattleMatch {
    final UUID id=UUID.randomUUID();
    final long created;
    final Map<UUID,Fighter> players=new LinkedHashMap<>();
    final List<Item> loot=new ArrayList<>();
    final List<Bullet> bullets=new ArrayList<>();
    static final int MAX_BULLETS=512,PREWARM_BULLETS=64;
    final ArrayDeque<Bullet> freeBullets=new ArrayDeque<>(MAX_BULLETS);
    final Random random;
    UUID host,rematchRoom;
    String phase="waiting";
    long startsAt,finishedAt,lastStep,lastBroadcast;
    double elapsed,scale=1;
    int nextId,rosterVersion;
    final Set<Integer> supplies=new HashSet<>();
    final List<double[]> zoneCenters=new ArrayList<>();
    boolean practice,manualStart;
    /** 상주 에이전트 방 (작업지시 3번): 에이전트가 실제 자리 · 준비 상태로 기다리다 사람이 들어오면 함께 시작 */
    boolean resident;
    long firstHumanAt;
    /** 상주 방에 사람 없이 에이전트만 (2명 이상) 앉아 있기 시작한 시각 (0 = 아님). 가상 경기 타이머 */
    long humanlessSince;
    /** AI로 채우기 (방장이 정함, 0~7): 방장이 시작을 누르면 쉬는 에이전트를 이만큼 앉힌다 */
    int aiFill;
    String lobbyMode="queue",roomName="그림 총 배틀로얄",visibility="public",joinCode,gameMode="solo";
    String difficulty="normal";
    BattleFpsBridge.Match fps;
    /** 끝난 이유 (battle_matches.end_reason): last_standing · time_limit. 서버 규칙만 정하고 클라이언트 메시지는 건드리지 못한다 */
    String endReason;
    /** 관리자 강제 종료 (5번 추가할 일 A-3). null 이면 강제 종료 안 됨. 한 번 정하면 바뀌지 않는다 */
    record AdminEnd(UUID adminPlayerId,String reason,long at,String phaseBefore,UUID auditId) {
        Map<String,Object> view(){return map("adminPlayerId",adminPlayerId,"reason",reason,"at",at,"phaseBefore",phaseBefore,"auditId",auditId);}
    }
    AdminEnd adminEnd;
    /** FPS 경기 준비 중 사람 소켓이 끊겨도 이 시간 안에 다시 붙으면 경기 준비를 취소하지 않는다 (브라우저가 맵을 읽느라 몇 초 멈춰도 이어지게) */
    static final long LOADING_RECONNECT_GRACE_MS=10_000;
    /** 마지막으로 FPS 경기 준비가 대기실로 돌아간 이유 (로그용, 화면에는 보내지 않는다) */
    String cancelReason;
    /** 방 하나의 tick 처리 시간 (BattleService.tickAt 이 잰다, 관리자 화면 A-1). 10초 창 최댓값 */
    long tickNanosLast,tickNanosMax,tickWindowStartedAt;
    void tickMeasured(long nanos,long now){
        tickNanosLast=nanos;
        if(now-tickWindowStartedAt>=10_000){tickWindowStartedAt=now;tickNanosMax=nanos;}
        else if(nanos>tickNanosMax)tickNanosMax=nanos;
    }
    BattleBots bots;
    final ArrayDeque<Map<String,Object>> worldEvents=new ArrayDeque<>();
    long visualSequence,eliminationSequence;
    final ArrayDeque<Map<String,Object>> soundEvents=new ArrayDeque<>();
    final ArrayDeque<Map<String,Object>> chatMessages=new ArrayDeque<>();
    long chatSequence;
    long soundSequence;
    void sound(String kind,Fighter p){
        soundEvents.addLast(map("id",++soundSequence,"at",elapsed,"kind",kind,"actor",p.id,"x",p.x,"z",p.z,"category",kind.equals("shot")?p.gun().category:"","stepMode",p.prone||p.crouched?"crouch":BattleLocomotion.sprint(p)?"sprint":"walk"));
        while(soundEvents.size()>96)soundEvents.removeFirst();
        if(bots!=null)bots.onSound(p,kind);
    }
    void visual(String type,Object... fields){
        Map<String,Object> e=map("id",++visualSequence,"type",type,"at",elapsed);e.putAll(map(fields));
        worldEvents.addLast(e);while(worldEvents.size()>128)worldEvents.removeFirst();
    }

    static final class Gun {
        final String id=UUID.randomUUID().toString(),category;
        int magazine;
        int burst;double lastFired=-10;
        Gun(String category){BattleRules.category(category);this.category=category;magazine=(int)BattleRules.stat(category,"magazine");}
        double damage(){return BattleRules.stat(category,"damage");}
        double reload(){return BattleRules.stat(category,"reload");}
        double spread(){return BattleRules.stat(category,"spread");}
        double shotSpread(double now){
            if(!category.equals("rifle"))return spread();
            burst=now-lastFired>BattleRules.stat(category,"burstReset")?1:burst+1;lastFired=now;
            return spread()*Math.min(BattleRules.stat(category,"burstSpreadMax"),1+(burst-1)*BattleRules.stat(category,"burstSpreadGrowth"));
        }
        Object view(){return map("id",id,"category",category,"magazine",magazine);}
    }
    record FireAim(double yaw,double pitch) {}
    record ChatPolicy(String scope,int team) {}
    record ChatDraft(UUID id,String name,String text,ChatPolicy policy) {}
    static final class Fighter {
        long lastChat;final com.ssafy.seoulisland.island.ChatSpamGuard.State chatSpam=new com.ssafy.seoulisland.island.ChatSpamGuard.State();
        final UUID id;final String name;final JsonNode art,look;
        final Gun[] guns=new Gun[2];
        final Map<String,Integer> ammo=new LinkedHashMap<>(Map.of("pistol",0,"rifle",0,"shotgun",0));
        double x,z,yaw,pitch,hp=100,damage,survived,ix,iz,fireAt,footAt;
        boolean alive=true,left,fire,bot,crouched,prone,sprintWanted,aim,autoAmmo,ready;
        /** 상주 에이전트 자리: 실제 에이전트 계정 · 경기 중에는 FPS 워커 두뇌가 이 에이전트의 숙련도(skill)로 움직인다 */
        boolean agent;
        /** AI로 채우기로 앉은 에이전트 (경기가 끝나면 방에서 풀어 준다) */
        boolean fill;
        Map<String,Object> skill;
        FireAim fireIntent;
        double lift,vaultReady;
        BattleLocomotion.Vault vault;
        int slot,heals,kills,placement,team;
        long detachedAt,inputAt,lastSeq=-1,processedSeq=-1,reloadUntil,healUntil;
        String socket,reloadGun;
        final ArrayDeque<Map<String,Object>> events=new ArrayDeque<>();
        final ArrayDeque<BattleDamageRecap.Entry> damageLog=new ArrayDeque<>();
        final BattleTelemetry telemetry=new BattleTelemetry();
        String eliminationCause;
        Fighter(UUID id,String name,JsonNode art,JsonNode look,long now){this.id=id;this.name=name;this.art=art;this.look=look;detachedAt=now;}
        Gun gun(){return guns[slot];}
        boolean connected(){return bot||socket!=null;}
        void event(String type,String text){if(events.size()<20)events.add(map("type",type,"text",text));}
    }
    static final class Item {
        int id;String type,category;double x,z;int amount;Gun gun;
        Object view(){return map("id",id,"type",type,"category",category==null?"":category,"x",x,"y",BattleTerrain.height(x,z),"z",z,"amount",amount,"gun",gun==null?null:gun.view());}
    }
    static final class Bullet {
        int id,volley;UUID owner;double x,y,z,vx,vy,vz,life,damage,range,travel;String category;
        final double[] rayStart=new double[3],rayEnd=new double[3];
        Object view(){return map("id",id,"owner",owner,"category",category,"x",x,"y",y,"z",z,"vx",vx,"vy",vy,"vz",vz);}
    }
    BattleMatch(long now,Random random){created=now;lastStep=now;this.random=random;for(int i=0;i<PREWARM_BULLETS;i++)freeBullets.addLast(new Bullet());}
    Bullet acquireBullet(){Bullet b=freeBullets.pollLast();return b==null?new Bullet():b;}
    private void recycleBullet(Bullet b){
        b.id=0;b.volley=0;b.owner=null;b.category=null;
        b.x=b.y=b.z=b.vx=b.vy=b.vz=b.life=b.damage=b.range=b.travel=0;
        Arrays.fill(b.rayStart,0);Arrays.fill(b.rayEnd,0);
        if(freeBullets.size()<MAX_BULLETS)freeBullets.addLast(b);
    }
    void reclaimBullets(){
        int live=0;
        for(int i=0;i<bullets.size();i++){Bullet b=bullets.get(i);if(b.life<=0)recycleBullet(b);else{if(live!=i)bullets.set(live,b);live++;}}
        while(bullets.size()>live)bullets.removeLast();
    }
    void clearBullets(){for(Bullet b:bullets)recycleBullet(b);bullets.clear();}
    synchronized void join(UUID id,String name,JsonNode art,JsonNode look,long now){
        // 사람 먼저: 꽉 찬 상주 방이면 에이전트 한 명이 자리를 비켜 준다
        if(phase.equals("waiting")&&players.size()>=8&&!players.containsKey(id))yieldAgent();
        require(phase.equals("waiting")&&players.size()<8,"참가할 수 없는 방이에요");
        if(players.containsKey(id))return;
        Fighter fighter=new Fighter(id,name,art,look,now);if(gameMode.equals("team")){long one=players.values().stream().filter(p->!p.left&&p.team==1).count(),two=players.values().stream().filter(p->!p.left&&p.team==2).count();fighter.team=one<=two?1:2;}players.put(id,fighter);if(host==null)host=id;rosterVersion++;
    }
    synchronized void addPracticeBots(long now){addPracticeBots(now,null);}
    /** 상주 에이전트 앉히기: 실제 계정 id · 이름, 연결된 것으로 · 준비 완료. 경기 중 입력은 FPS 워커 두뇌(skill) */
    synchronized void seatAgent(UUID id,String name,Map<String,Object> skill,long now){seatAgent(id,name,skill,null,now);}
    /** look = 그 에이전트가 섬에서 입는 생김새 (사람과 같은 방식으로 화면에 보인다) */
    synchronized Fighter seatAgent(UUID id,String name,Map<String,Object> skill,JsonNode look,long now){
        require(phase.equals("waiting")&&players.size()<8,"참가할 수 없는 방이에요");
        if(players.containsKey(id)){Fighter p=players.get(id);if(!p.left)return p;players.remove(id);}
        Fighter fighter=new Fighter(id,name,null,look,now);fighter.bot=true;fighter.agent=true;fighter.ready=true;fighter.skill=skill;
        if(gameMode.equals("team")){long one=players.values().stream().filter(p->!p.left&&p.team==1).count(),two=players.values().stream().filter(p->!p.left&&p.team==2).count();fighter.team=one<=two?1:2;}
        players.put(id,fighter);rosterVersion++; // 에이전트는 방장이 되지 않는다 (방장 = 처음 들어온 사람)
        return fighter;
    }
    /** 아직 앉지 않은 AI로 채우기 자리 수 (빈자리까지만) */
    int pendingFill(){
        if(practice||!phase.equals("waiting"))return 0;
        long seated=players.values().stream().filter(p->p.fill&&!p.left).count();
        return (int)Math.max(0,Math.min(aiFill-seated,8-players.size()));
    }
    /** 방장이 AI로 채우기 수를 바꾼다. 줄이면 이미 앉은 채우기 에이전트를 내보낸다 (나간 id) */
    synchronized List<UUID> setAiFill(UUID by,int count){
        require(!practice,"연습 경기에서는 바꿀 수 없어요");
        require(phase.equals("waiting"),"대기실에서만 바꿀 수 있어요");
        require(Objects.equals(host,by),"방장만 바꿀 수 있어요");
        require(count>=0&&count<=7,"AI는 0~7명까지 채울 수 있어요");
        List<UUID> out=new ArrayList<>();
        if(aiFill!=count){aiFill=count;rosterVersion++;}
        List<Fighter> seated=players.values().stream().filter(p->p.fill&&!p.left).toList();
        for(int i=seated.size()-1;i>=count;i--){players.remove(seated.get(i).id);out.add(seated.get(i).id);rosterVersion++;}
        return out;
    }
    long humans(){return players.values().stream().filter(p->!p.bot&&!p.left).count();}
    long agentSeats(){return players.values().stream().filter(p->p.agent&&!p.left).count();}
    java.util.Set<UUID> agentIds(){java.util.Set<UUID> out=new java.util.HashSet<>();for(Fighter p:players.values())if(p.agent)out.add(p.id);return out;}
    /** 대기실에서 에이전트 한 명 내보내기 (사람에게 자리 양보). 비켜 준 id (없으면 null) */
    synchronized UUID yieldAgent(){
        if(!phase.equals("waiting"))return null;
        Fighter out=players.values().stream().filter(p->p.agent&&!p.left).findFirst().orElse(null);
        if(out==null)return null;
        players.remove(out.id);if(Objects.equals(host,out.id))host=nextHost();rosterVersion++;return out.id;
    }
    /** 같이 하는 섬 주민 (npc-play-friends 3): 첫 봇이 그 주민 이름을 쓴다. 두뇌는 다른 봇과 같고, 혼자 하는 연습방이라 내 화면에만 보인다 */
    static String companionName(String name){
        if(name==null)return null;String n=name.strip();
        return n.matches("[가-힣A-Za-z0-9 ]{1,12}")&&!n.startsWith("[BOT]")?n:null;
    }
    synchronized void addPracticeBots(long now,String companion){
        require(phase.equals("waiting")&&players.size()==1,"혼자 시작하는 연습방에서만 봇을 추가할 수 있어요");
        practice=true;
        JsonNode empty=new tools.jackson.databind.json.JsonMapper().readTree("{}");
        String friend=companionName(companion);
        for(int i=1;i<=7;i++){UUID botId=UUID.randomUUID();Fighter p=new Fighter(botId,i==1&&friend!=null?friend:"[BOT] 연습봇 "+i,empty,null,now);p.bot=true;players.put(botId,p);}
        bots=new BattleBots(this);rosterVersion++;
    }
    synchronized void attach(UUID id,String socket,long now){
        Fighter p=member(id);require(!p.left,"이미 퇴장했어요");require(p.connected()||now-p.detachedAt<30_000,"재접속 시간이 끝났어요");
        p.socket=socket;p.detachedAt=0;stop(p);p.processedSeq=p.lastSeq;if(manualStart&&phase.equals("waiting"))p.ready=false;rosterVersion++;
    }
    synchronized void detach(UUID id,String socket,long now){
        Fighter p=players.get(id);if(p!=null&&Objects.equals(p.socket,socket)){
            // FPS 경기 준비(로딩 · 카운트다운) 중에는 잠깐 끊겨도 준비 · 방장을 그대로 둔다 (LOADING_RECONNECT_GRACE_MS 안에 다시 붙으면 이어 감)
            boolean keep=fpsStarting();
            p.socket=null;p.detachedAt=now;if(!keep)p.ready=false;stop(p);
            if(!keep&&Objects.equals(host,id)&&(phase.equals("waiting")||phase.equals("countdown")))host=nextHost();rosterVersion++;
        }
    }
    /** FPS 경기 준비 중 (로딩 · 카운트다운) */
    boolean fpsStarting(){return fps!=null&&(phase.equals("loading")||phase.equals("countdown"));}
    /** 경기 준비를 취소할 이유 (없으면 null): 로딩 실패 · 로딩 기한 · 사람이 나감 · 사람 연결이 다시 붙기 유예보다 오래 끊김 */
    String fpsCancelReason(long now){
        if(fps.loadingFailed)return fps.failReason==null?"load-failed":fps.failReason;
        if(now>=fps.loadingDeadline)return "loading-deadline";
        for(Fighter p:players.values()){
            if(p.bot)continue;
            if(p.left)return "human-left:"+p.id;
            if(!p.connected()&&now-p.detachedAt>=LOADING_RECONNECT_GRACE_MS)return "human-disconnected:"+p.id;
        }
        return null;
    }
    synchronized void leave(UUID id,long now){
        Fighter p=players.get(id);if(p==null||p.left)return;
        // H2 (D-3): 끝난 뒤 나가기는 소켓만 정리한다. 우승자 alive · placement · 총은 그대로 (저장 결과와 화면이 같게)
        if(phase.equals("finished")){p.left=true;p.socket=null;return;}
        if(fps!=null&&Set.of("loading","countdown","playing").contains(phase)){p.left=true;p.socket=null;return;}
        stop(p);p.left=true;p.socket=null;
        if(phase.equals("waiting")){players.remove(id);if(Objects.equals(host,id)||!players.containsKey(host))host=nextHost();rosterVersion++;}
        else {p.eliminationCause="leave";eliminate(p);resolveDeaths(now);if(Objects.equals(host,id))host=nextHost();}
    }
    /** 다음 방장: 들어온 순서대로 연결된 사람 → 연결이 끊긴 사람. 봇 · 에이전트는 방장이 되지 않는다 (사람이 없으면 null) */
    UUID nextHost(){return players.values().stream().filter(p->!p.bot&&!p.left&&p.connected()).map(p->p.id).findFirst().orElseGet(()->players.values().stream().filter(p->!p.bot&&!p.left).map(p->p.id).findFirst().orElse(null));}
    synchronized void ready(UUID id,boolean ready){Fighter p=member(id);require(phase.equals("waiting")&&!p.left&&p.connected(),"연결된 대기실에서 준비를 바꿀 수 있어요");if(p.ready!=ready){p.ready=ready;rosterVersion++;}}
    synchronized void team(UUID id,int team){
        Fighter p=member(id);require(gameMode.equals("team"),"팀전에서만 팀을 바꿀 수 있어요");
        require(phase.equals("waiting")&&!p.left&&p.connected(),"연결된 대기실에서 팀을 바꿀 수 있어요");require(team==1||team==2,"1팀 또는 2팀을 골라 주세요");
        if(p.team!=team){p.team=team;p.ready=false;rosterVersion++;}
    }
    private static final com.ssafy.seoulisland.island.ChatSpamGuard DEFAULT_CHAT_SPAM=com.ssafy.seoulisland.island.ChatSpamGuard.battleDefaults();
    synchronized ChatDraft beginChat(UUID id,String raw,long now){return beginChat(id,raw,now,DEFAULT_CHAT_SPAM);}
    /** 도배(같은 말 반복 · 빠른 연속)는 IllegalArgumentException 으로 보낸 사람에게만 안내 */
    synchronized ChatDraft beginChat(UUID id,String raw,long now,com.ssafy.seoulisland.island.ChatSpamGuard spam){
        Fighter sender=member(id);require(!sender.left&&sender.connected(),"연결된 경기방에서만 채팅할 수 있어요");ChatPolicy policy=chatPolicy(sender);
        String text=com.ssafy.seoulisland.island.ChatSensitive.mask(cleanChat(raw));require(!text.isEmpty()&&text.codePointCount(0,text.length())<=80&&text.codePoints().noneMatch(Character::isISOControl),"채팅은 1~80자로 입력해 주세요");
        if(now-sender.lastChat<500)return null;sender.lastChat=now;
        String spamRefusal=(spam==null?DEFAULT_CHAT_SPAM:spam).check(sender.chatSpam,text,now);require(spamRefusal==null,spamRefusal);
        return new ChatDraft(id,sender.name,text,policy);
    }
    synchronized Map<String,Object> finishChat(ChatDraft draft,String text,long now){
        Fighter sender=players.get(draft.id());if(sender==null||sender.left||!sender.connected())return null;
        ChatPolicy current;try{current=chatPolicy(sender);}catch(IllegalArgumentException ignored){return null;}if(!current.equals(draft.policy()))return null;
        Map<String,Object> message=map("id",sender.id,"seq",++chatSequence,"name",draft.name(),"sender",draft.name(),"senderTeam",sender.team,"text",text,"at",now,"scope",current.scope(),"team",current.team());
        chatMessages.addLast(message);while(chatMessages.size()>30)chatMessages.removeFirst();return message;
    }
    ChatPolicy chatPolicy(Fighter sender){
        require(!practice,"연습 경기에서는 채팅을 사용할 수 없어요");
        require(phase.equals("waiting"),"채팅은 대기실에서만 사용할 수 있어요");
        return new ChatPolicy("all",0);
    }
    synchronized List<Map<String,Object>> chatHistory(UUID viewer){
        Fighter recipient=member(viewer);if(!phase.equals("waiting"))return List.of();return chatMessages.stream().filter(message->chatVisible(message,recipient)).toList();
    }
    boolean chatVisible(Map<String,Object> message,Fighter recipient){return ((Number)message.get("team")).intValue()==0||((Number)message.get("team")).intValue()==recipient.team;}
    static String cleanChat(String value){return value==null?"":Normalizer.normalize(value,Normalizer.Form.NFKC).strip().replaceAll("\\s+"," ");}
    boolean teamsReady(){return teamsReady(0);}
    /** extra = 시작할 때 더 앉을 에이전트 수 (적은 팀부터 채워지므로 빈 팀 수만큼이면 된다) */
    boolean teamsReady(int extra){
        if(!gameMode.equals("team"))return true;
        Set<Integer> teams=players.values().stream().filter(p->!p.left).map(p->p.team).collect(java.util.stream.Collectors.toSet());
        return 2-(int)Set.of(1,2).stream().filter(teams::contains).count()<=extra;
    }
    boolean canStart(){return canStart(0);}
    boolean canStart(int extra){int minimum=manualStart?2:4;return phase.equals("waiting")&&players.size()+extra>=minimum&&teamsReady(extra)&&players.values().stream().allMatch(p->p.connected()&&!p.left&&(!manualStart||p.ready));}
    String startReason(){return startReason(0);}
    String startReason(int extra){
        if(!phase.equals("waiting"))return "이미 시작한 경기예요";
        int minimum=manualStart?2:4;if(players.size()+extra<minimum)return minimum+"명 이상 모이면 시작할 수 있어요";
        if(!teamsReady(extra))return "1팀과 2팀에 최소 1명씩 있어야 시작할 수 있어요";
        if(players.values().stream().anyMatch(p->!p.connected()||p.left))return "참가자의 연결을 기다리고 있어요";
        if(manualStart&&players.values().stream().anyMatch(p->!p.ready))return "모두 준비되면 방장이 시작을 눌러 주세요";
        return "모두 준비됐어요. 방장이 시작을 눌러 주세요";
    }
    synchronized void start(long now){
        require(canStart(),startReason());
        if(fps!=null){phase="loading";fps.loadingDeadline=now+90_000;startsAt=0;rosterVersion++;return;}
        scale=players.size()==4?.75:1;int i=0,n=players.size();
        planZones();
        for(Fighter p:players.values()){
            double a=i++*Math.PI*2/n;p.x=Math.cos(a)*80*scale;p.z=Math.sin(a)*80*scale;p.yaw=a-Math.PI/2;
            add("gun",p.x+Math.cos(a+Math.PI/2)*5,p.z+Math.sin(a+Math.PI/2)*5,new String[]{"pistol","rifle","shotgun"}[(i-1)%3],1);
        }
        var spots=BattleRules.DATA.path("map").path("environment").path("lootSpots");
        for(int j=0;j<48;j++){
            double x=0,z=0;boolean placed=false;
            for(int attempt=0;attempt<40&&!placed;attempt++){
                if(attempt==0&&j<spots.size()){x=spots.get(j).path("x").asDouble();z=spots.get(j).path("z").asDouble();}
                else {double a=random.nextDouble()*Math.PI*2,r=12+random.nextDouble()*78*scale;x=Math.cos(a)*r;z=Math.sin(a)*r;}
                placed=BattleRules.walkable(x,z);
            }
            if(!placed)continue;
            String type=j%4==0?"gun":j%4==1?"heal":"ammo";
            String category=new String[]{"pistol","rifle","shotgun"}[j%3];add(type,x,z,category,type.equals("ammo")?ammoPack(category):1);
        }
        phase="countdown";startsAt=now+3_000;lastStep=startsAt;rosterVersion++;
    }
    void add(String type,double x,double z,String category,int amount){
        Item it=new Item();it.id=++nextId;it.type=type;it.x=x;it.z=z;it.category=category;it.amount=amount;
        if(type.equals("gun")){it.gun=new Gun(category);it.amount=(int)(BattleRules.stat(category,"magazine")*BattleRules.DATA.path("pacing").path("pickupReserveMagazines").asInt(2));}loot.add(it);
    }
    static int ammoPack(String category){return BattleRules.DATA.path("pacing").path("ammoPacks").path(category).asInt(24);}
    synchronized void input(UUID id,long seq,double x,double z,double yaw,double pitch,boolean fire,long now){
        input(id,seq,x,z,yaw,pitch,fire,false,false,false,false,now);
    }
    synchronized void input(UUID id,long seq,double x,double z,double yaw,double pitch,boolean fire,boolean sprint,boolean crouch,boolean aim,boolean autoAmmo,long now){
        input(id,seq,x,z,yaw,pitch,fire,sprint,crouch,aim,autoAmmo,false,now);
    }
    synchronized void input(UUID id,long seq,double x,double z,double yaw,double pitch,boolean fire,boolean sprint,boolean crouch,boolean aim,boolean autoAmmo,boolean cancelFire,long now){
        input(id,seq,x,z,yaw,pitch,fire,sprint,crouch,aim,autoAmmo,false,cancelFire,now);
    }
    synchronized void input(UUID id,long seq,double x,double z,double yaw,double pitch,boolean fire,boolean sprint,boolean crouch,boolean aim,boolean autoAmmo,boolean prone,boolean cancelFire,long now){
        if(fps!=null)return;
        Fighter p=member(id);if(!phase.equals("playing")||!p.alive||seq<=p.lastSeq)return;
        if(!Double.isFinite(x)||!Double.isFinite(z)||!Double.isFinite(yaw)||!Double.isFinite(pitch))return;
        p.lastSeq=seq;p.ix=Math.clamp(x,-1,1);p.iz=Math.clamp(z,-1,1);BattleLocomotion.posture(p,prone,crouch,Math.atan2(Math.sin(yaw),Math.cos(yaw)));p.pitch=Math.clamp(pitch,-1.1,1.1);
        if(cancelFire)p.fireIntent=null;
        else if(fire&&!p.fire&&p.fireIntent==null)p.fireIntent=new FireAim(p.yaw,p.pitch);
        p.fire=fire&&!cancelFire;p.inputAt=now;
        p.sprintWanted=sprint;p.aim=aim;p.autoAmmo=autoAmmo;
        if(Math.hypot(x,z)>.01||fire)p.healUntil=0;
    }
    synchronized void action(UUID id,String type,int target,String token,String choice,long now){
        require(fps==null,"FPS 경기 화면에서 조작해 주세요");
        Fighter p=member(id);require(phase.equals("playing")&&p.alive&&!p.left,"지금은 조작할 수 없어요");
        require(p.vault==null,"장애물을 넘은 뒤 조작해 주세요");
        switch(type){
            case "vault" -> {BattleLocomotion.start(p,elapsed);cancelGunAction(p);}
            case "pickup" -> pickup(p,target);
            case "slot" -> {require(target>=0&&target<2,"슬롯이 올바르지 않아요");if(p.slot!=target){p.slot=target;cancelGunAction(p);} }
            case "drop" -> {if(p.gun()!=null){drop(p,p.slot);cancelGunAction(p);} }
            case "reload" -> {Gun g=p.gun();if(g!=null&&p.reloadUntil==0&&g.magazine<BattleRules.stat(g.category,"magazine")&&p.ammo.get(g.category)>0){p.fireIntent=null;p.healUntil=0;p.reloadGun=g.id;p.reloadUntil=now+Math.round(g.reload()*1000);} }
            case "heal" -> {if(p.hp<100&&p.heals>0&&p.healUntil==0){p.fireIntent=null;p.reloadUntil=0;p.healUntil=now+3_000;p.fire=false;} }
            default -> throw new IllegalArgumentException("알 수 없는 조작이에요");
        }
    }
    void pickup(Fighter p,int id){
        Item it=loot.stream().filter(i->i.id==id).findFirst().orElseThrow(()->new IllegalArgumentException("이미 다른 사람이 주웠어요"));
        require(Math.hypot(it.x-p.x,it.z-p.z)<=2.6&&canReachLoot(p,it),"가까이 다가가서 주워 주세요");
        boolean consumed=true;
        switch(it.type){
            case "gun" -> {int slot=p.guns[0]==null?0:p.guns[1]==null?1:p.slot;if(p.guns[slot]!=null)drop(p,slot);p.guns[slot]=it.gun;p.slot=slot;cancelGunAction(p);
                p.telemetry.armed(elapsed,it.gun.category);
                int cap=(int)BattleRules.stat(it.gun.category,"maxAmmo");p.ammo.compute(it.gun.category,(k,v)->Math.min(cap,v+it.amount));rosterVersion++;}
            case "ammo" -> {int cap=(int)BattleRules.stat(it.category,"maxAmmo"),old=p.ammo.get(it.category);require(old<cap,"이 탄약은 가득 찼어요");int taken=Math.min(cap-old,it.amount);p.ammo.put(it.category,old+taken);it.amount-=taken;consumed=it.amount<=0;}
            case "heal" -> {require(p.heals<2,"회복 슬롯이 가득 찼어요");p.heals++;}
            default -> throw new IllegalArgumentException("알 수 없는 아이템이에요");
        }
        if(consumed)loot.remove(it);p.event("pickup",it.type);
    }
    static boolean canReachLoot(Fighter p,Item it){double[] from={p.x,BattleLocomotion.eye(p),p.z},to={it.x,BattleTerrain.height(it.x,it.z)+.18,it.z};return BattleRules.clearSight(from,to,1);}
    void autoAmmo(Fighter p){if(!p.autoAmmo||p.bot||p.vault!=null)return;for(var it:new ArrayList<>(loot))if(it.type.equals("ammo")&&Math.hypot(it.x-p.x,it.z-p.z)<=1.6&&Arrays.stream(p.guns).anyMatch(g->g!=null&&g.category.equals(it.category))&&p.ammo.get(it.category)<BattleRules.stat(it.category,"maxAmmo")&&canReachLoot(p,it))pickup(p,it.id);}
    void drop(Fighter p,int slot){
        Gun g=p.guns[slot];if(g==null)return;
        double[] point=dropPoint(p);Item it=new Item();it.id=++nextId;it.type="gun";it.category=g.category;it.gun=g;it.x=point[0];it.z=point[1];it.amount=0;loot.add(it);p.guns[slot]=null;rosterVersion++;
    }
    double[] dropPoint(Fighter p){if(BattleRules.walkable(p.x,p.z))return new double[]{p.x,p.z};for(double radius:new double[]{.8,1.6,2.4,3.2,4})for(int i=0;i<16;i++){double a=i*Math.PI/8,x=p.x+Math.cos(a)*radius,z=p.z+Math.sin(a)*radius;if(BattleRules.walkable(x,z))return new double[]{x,z};}return new double[]{p.x,p.z};}
    void dropReserve(Fighter p){double[] point=dropPoint(p);for(String category:List.of("pistol","rifle","shotgun")){int count=p.ammo.get(category);if(count>0){add("ammo",point[0],point[1],category,count);p.ammo.put(category,0);}}}
    void cancelGunAction(Fighter p){p.fireIntent=null;p.reloadUntil=0;p.reloadGun=null;p.healUntil=0;p.fire=false;}
    void planZones(){
        zoneCenters.clear();double x=0,z=0;
        for(JsonNode row:BattleRules.DATA.path("zone")){
            double allowance=(row.path("from").asDouble()-row.path("to").asDouble())*scale;
            if(allowance>0)for(int attempt=0;attempt<100;attempt++){
                double angle=random.nextDouble()*Math.PI*2,distance=random.nextDouble()*allowance*.7,nx=x+Math.cos(angle)*distance,nz=z+Math.sin(angle)*distance;
                if(BattleRules.walkable(nx,nz)){x=nx;z=nz;break;}
            }
            zoneCenters.add(new double[]{x,z});
        }
    }
    double[] zoneCenter(){
        double[] previous={0,0};int i=0;
        for(JsonNode row:BattleRules.DATA.path("zone")){
            double[] next=zoneCenters.isEmpty()?previous:zoneCenters.get(i++);
            double start=row.path("start").asDouble()*scale,end=row.path("end").asDouble()*scale;
            if(elapsed<=end){double t=Math.clamp((elapsed-start)/Math.max(.001,end-start),0,1);return new double[]{previous[0]+(next[0]-previous[0])*t,previous[1]+(next[1]-previous[1])*t};}
            previous=next;
        }
        return previous;
    }
    Object nextZone(){
        int i=0;
        for(JsonNode row:BattleRules.DATA.path("zone")){
            double[] center=zoneCenters.isEmpty()?new double[]{0,0}:zoneCenters.get(i++);
            if(row.path("end").asDouble()*scale>=elapsed&&row.path("to").asDouble()<row.path("from").asDouble())return map("x",center[0],"z",center[1],"radius",row.path("to").asDouble()*scale,"in",Math.max(0,row.path("start").asDouble()*scale-elapsed));
        }
        return null;
    }
    synchronized void tick(long now){
        if(fps!=null&&phase.equals("playing"))return;
        if(fps!=null&&(phase.equals("loading")||phase.equals("countdown"))){
            String reason=fpsCancelReason(now);
            if(reason!=null){
                cancelReason=reason;
                phase="waiting";startsAt=0;players.values().removeIf(p->p.left);if(host==null||!players.containsKey(host)||!players.get(host).connected())host=nextHost();
                for(Fighter p:players.values()){p.ready=p.agent;p.hp=100;p.alive=true;stop(p);}rosterVersion++;
            }
            return;
        }
        List<Fighter> expired=new ArrayList<>();for(Fighter p:players.values())if(!p.left&&!p.connected()&&now-p.detachedAt>=30_000)expired.add(p);
        if(phase.equals("playing")&&expired.size()>1){
            // 같은 순간 만료된 사람은 함께 나간다 (D-4: 전원 만료 = all_left, 마지막 한 명이 "우승" 으로 남지 않게)
            for(Fighter p:expired){stop(p);p.left=true;p.socket=null;p.eliminationCause="leave";eliminate(p);}
            resolveDeaths(now);if(host==null||!players.containsKey(host)||players.get(host).left)host=nextHost();
        }else for(Fighter p:expired)leave(p.id,now);
        int minimum=manualStart?2:4;
        if(phase.equals("countdown")&&(players.values().stream().filter(p->p.connected()&&!p.left).count()<minimum||manualStart&&players.values().stream().anyMatch(p->p.left||!p.connected()||!p.ready))){
            phase="waiting";startsAt=0;loot.clear();clearBullets();players.values().removeIf(p->p.left);if(host==null||!players.containsKey(host)||!players.get(host).connected())host=nextHost();rosterVersion++;for(Fighter p:players.values()){p.alive=true;p.hp=100;p.ready=p.agent;}return;
        }
        if(phase.equals("countdown")&&now>=startsAt){phase="playing";lastStep=startsAt;}
        if(fps!=null)return;
        if(!phase.equals("playing"))return;
        int steps=0;while(now-lastStep>=50&&steps++<4){lastStep+=50;step(.05,lastStep);}
        if(steps>4)lastStep=now; // bounded catch-up; never integrate one unbounded jump
    }
    void step(double dt,long now){
        if(!phase.equals("playing"))return;elapsed+=dt;
        if(bots!=null)bots.update(now);
        for(Fighter p:players.values()){
            if(!p.alive||p.left)continue;
            if(!p.connected()||now-p.inputAt>350)stop(p);
            if(BattleTelemetry.dry(p))p.telemetry.drySeconds+=dt;
            double previousX=p.x,previousZ=p.z;
            BattleLocomotion.move(p,dt);autoAmmo(p);
            if(p.vault==null&&Math.hypot(p.x-previousX,p.z-previousZ)>.005&&elapsed>=p.footAt){p.footAt=elapsed+(p.prone||p.crouched?.65:BattleLocomotion.sprint(p)?.28:.4);sound("step",p);}
            p.processedSeq=p.lastSeq;
            Gun g=p.gun();
            if(p.reloadUntil>0&&now>=p.reloadUntil){if(g!=null&&g.id.equals(p.reloadGun)){int n=Math.min((int)BattleRules.stat(g.category,"magazine")-g.magazine,p.ammo.get(g.category));g.magazine+=n;p.ammo.merge(g.category,-n,Integer::sum);}p.reloadUntil=0;}
            if(p.healUntil>0&&now>=p.healUntil){if(p.heals>0){p.heals--;p.hp=Math.min(100,p.hp+35);p.event("healComplete","");}p.healUntil=0;}
            // A short down/up before this tick retains exactly one click's aim.
            // Consume even when blocked: never replay a click after a reload/cooldown.
            FireAim fireAim=p.fireIntent;p.fireIntent=null;
            if(p.vault==null&&(p.fire||fireAim!=null)&&p.reloadUntil==0&&p.healUntil==0&&elapsed+1e-9>=p.fireAt){
                if(fireAim==null)shoot(p);else shoot(p,fireAim.yaw(),fireAim.pitch());
            }
        }
        for(Bullet b:bullets)advance(b,dt);
        reclaimBullets();
        double[] zone=BattleRules.zone(elapsed,scale);
        double[] center=zoneCenter();
        for(Fighter p:players.values())if(p.alive&&Math.hypot(p.x-center[0],p.z-center[1])>zone[0])hurt(p,zone[1]*dt,null);
        resolveDeaths(now);
        for(int at:new int[]{150,270})if(elapsed>=at*scale&&supplies.add(at)){for(int i=0;i<4;i++)add("heal",(i-2)*2,8,"rifle",1);for(int i=0;i<3;i++){String category=new String[]{"pistol","rifle","shotgun"}[i];add("ammo",(i-1)*2,10,category,ammoPack(category));}visual("supply","x",0,"y",BattleTerrain.height(0,8),"z",8);}
        if(elapsed>=480*scale&&!phase.equals("finished"))finishAtLimit(now);
    }
    void shoot(Fighter p){
        shoot(p,p.yaw,p.pitch);
    }
    void shoot(Fighter p,double aimYaw,double aimPitch){
        Gun g=p.gun();
        if(g==null){p.fireAt=elapsed+.75;players.values().stream().filter(t->t.alive&&!t.id.equals(p.id)&&!sameTeam(p,t)&&Math.hypot(t.x-p.x,t.z-p.z)<1.6&&visible(p.x,p.z,t.x,t.z)).findFirst().ifPresent(t->hurt(t,5,p));return;}
        if(g.magazine<=0)return;
        g.magazine--;double interval=BattleRules.stat(g.category,"interval");
        p.fireAt=p.fireAt>0&&p.fireAt+interval>elapsed+1e-9?p.fireAt+interval:elapsed+interval;
        p.telemetry.shotsFired++;
        p.telemetry.shot(g.category);
        int pellets=(int)BattleRules.stat(g.category,"pellets");
        double spread=g.shotSpread(elapsed),recoil=BattleRules.stat(g.category,"recoilPitch");
        for(int i=0;i<pellets&&bullets.size()<MAX_BULLETS;i++){
            double yaw=aimYaw+(random.nextDouble()-.5)*2*spread,pitch=aimPitch+recoil+(random.nextDouble()-.5)*spread,speed=BattleRules.stat(g.category,"speed");
            Bullet b=acquireBullet();b.id=++nextId;b.owner=p.id;b.volley=p.telemetry.shotsFired;b.x=p.x;b.y=BattleLocomotion.eye(p);b.z=p.z;b.vx=Math.sin(yaw)*Math.cos(pitch)*speed;b.vy=Math.sin(pitch)*speed;b.vz=-Math.cos(yaw)*Math.cos(pitch)*speed;b.range=BattleRules.stat(g.category,"range");b.life=b.range/speed;b.damage=g.damage();b.category=g.category;bullets.add(b);
        }
        p.event("shot","");
        visual("shot","actor",p.id,"category",g.category,"x",p.x,"y",BattleLocomotion.eye(p),"z",p.z,"yaw",aimYaw,"pitch",aimPitch);
        sound("shot",p);
    }
    void advance(Bullet b,double dt){
        if(b.life<=0)return;
        double span=Math.min(dt,b.life),nx=b.x+b.vx*span,ny=b.y+b.vy*span,nz=b.z+b.vz*span;
        double[] a=b.rayStart,end=b.rayEnd;a[0]=b.x;a[1]=b.y;a[2]=b.z;end[0]=nx;end[1]=ny;end[2]=nz;double first=BattleRules.worldHit(a,end);Fighter target=null;BattleHitboxes.Hit region=null;
        Fighter owner=players.get(b.owner);
        for(Fighter p:players.values())if(p.alive&&!p.left&&!p.id.equals(b.owner)&&!sameTeam(owner,p)){
            var hit=BattleHitboxes.trace(a,end,p);
            if(hit!=null&&hit.t()<first){first=hit.t();target=p;region=hit;}
        }
        if(target!=null){
            double travelled=b.travel+Math.sqrt(b.vx*b.vx+b.vy*b.vy+b.vz*b.vz)*span*first;
            double effective=BattleRules.stat(b.category,"effectiveRange"),falloff=travelled<=effective?1:Math.max(.35,1-(travelled-effective)/(b.range-effective)*.65);
            double hp=target.hp;Fighter source=players.get(b.owner);hurt(target,b.damage*falloff*region.multiplier(),source,b.category,travelled,region.region());
            double damage=hp-target.hp;if(source!=null&&damage>0){if(source.telemetry.ended==null&&source.telemetry.hitVolleys.add(b.volley))source.telemetry.shotsHit++;if(source.events.size()<20)source.events.add(map("type","hit","damage",damage,"category",b.category,"region",region.region(),"hitRegion",region.region(),"headshot",region.region().equals("head")));}
        }
        if(Double.isFinite(first)){
            double ix=b.x+(nx-b.x)*first,iy=b.y+(ny-b.y)*first,iz=b.z+(nz-b.z)*first;
            visual("impact","actor",b.owner,"target",target==null?null:target.id,"surface",target==null?"environment":"character","category",b.category,"region",region==null?null:region.region(),"hitRegion",region==null?null:region.region(),"headshot",region!=null&&region.region().equals("head"),"x",ix,"y",iy,"z",iz,
                "ground",iy<=BattleTerrain.height(ix,iz)+.04);
            b.life=0;
        }
        b.travel+=Math.sqrt(b.vx*b.vx+b.vy*b.vy+b.vz*b.vz)*span;b.x=nx;b.y=ny;b.z=nz;b.life-=span;
    }
    void hurt(Fighter target,double amount,Fighter source){
        hurt(target,amount,source,source==null?"zone":source.gun()==null?"melee":source.gun().category,source==null?0:Math.hypot(source.x-target.x,source.z-target.z));
    }
    void hurt(Fighter target,double amount,Fighter source,String weapon,double distance){
        hurt(target,amount,source,weapon,distance,null);
    }
    void hurt(Fighter target,double amount,Fighter source,String weapon,double distance,String region){
        if(!target.alive||sameTeam(source,target))return;double damage=Math.min(target.hp,amount);target.hp=Math.max(0,target.hp-amount);target.healUntil=0;
        if(source==null)target.telemetry.zoneDamage+=damage;else{target.telemetry.combatDamage+=damage;target.telemetry.combat(elapsed);if(source.alive)source.telemetry.combat(elapsed);}
        BattleDamageRecap.record(target,elapsed,damage,source,weapon,distance);
        if(source!=null){source.damage+=damage;source.telemetry.dealt(weapon,damage,target.hp==0);}
        if(bots!=null)bots.onHurt(target,damage,source);
        if(target.events.size()<20){
            // Only the victim receives an approximate direction; no hidden enemy position or id is exposed.
            var event=map("type","hurt","text",source==null?"자기장 밖이에요":"공격받았어요","cause",source==null?"zone":"combat","damage",damage);
            if(region!=null){event.put("region",region);event.put("hitRegion",region);event.put("headshot",region.equals("head"));}
            if(source!=null){double bearing=Math.atan2(source.x-target.x,-(source.z-target.z));event.put("bearing",Math.round(bearing/(Math.PI/4))*(Math.PI/4));}
            target.events.add(event);
        }
        if(target.hp==0){target.eliminationCause=source==null?"zone":"combat";if(source!=null)source.kills++;broadcastElimination(target,source,weapon);eliminate(target);}
    }
    void broadcastElimination(Fighter victim,Fighter killer,String weapon){
        var event=map("type","elimination","id",++eliminationSequence,"victim",victim.name,"victimTeam",victim.team,"killer",killer==null?"":killer.name,"killerTeam",killer==null?0:killer.team,"cause",killer==null?"zone":"melee".equals(weapon)?"melee":"combat","weapon",weapon);
        for(Fighter p:players.values())if(!p.left){while(p.events.size()>=20)p.events.removeFirst();p.events.addLast(event);}
    }
    void eliminate(Fighter p){if(!p.alive)return;p.alive=false;p.hp=0;p.survived=elapsed;p.telemetry.finish(p,elapsed);stop(p);cancelGunAction(p);drop(p,0);drop(p,1);dropReserve(p);visual("eliminate","actor",p.id,"x",p.x,"y",BattleTerrain.height(p.x,p.z),"z",p.z);}
    /** H3 (D-4): 일반 판에서 나가지 않은 사람이 0명 → 결과 없이 끝낸다 (BattleService.tickAt 이 aborted · all_left 로 저장, 보상 0) */
    static final String ALL_LEFT="all_left";
    void resolveDeaths(long now){
        if(!phase.equals("playing"))return;
        if(!practice&&players.values().stream().noneMatch(p->!p.bot&&!p.left)){
            phase="finished";finishedAt=now;endReason=ALL_LEFT;
            for(Fighter p:players.values())if(p.alive){p.survived=elapsed;p.telemetry.finish(p,elapsed);stop(p);}
            return;
        }
        if(gameMode.equals("team")){
            Set<Integer> aliveTeams=new HashSet<>();for(Fighter p:players.values())if(p.alive&&!p.left)aliveTeams.add(p.team);
            for(Fighter p:players.values())if(!p.alive&&p.placement==0)p.placement=2;
            if(aliveTeams.size()<=1){phase="finished";finishedAt=now;endReason="last_standing";Integer winner=aliveTeams.stream().findFirst().orElse(null);for(Fighter p:players.values()){p.placement=winner==null||p.team==winner?1:2;if(p.alive){p.survived=elapsed;p.telemetry.finish(p,elapsed);stop(p);}}}
            return;
        }
        long remaining=players.values().stream().filter(p->p.alive&&!p.left).count();
        for(Fighter p:players.values())if(!p.alive&&p.placement==0)p.placement=(int)remaining+1;
        if(remaining<=1){phase="finished";finishedAt=now;endReason="last_standing";for(Fighter p:players.values())if(p.alive){p.placement=1;p.survived=elapsed;p.telemetry.finish(p,elapsed);stop(p);}}
    }
    void finishAtLimit(long now){
        phase="finished";finishedAt=now;endReason="time_limit";Set<Integer> winners=new HashSet<>();
        if(gameMode.equals("team")){
            Map<Integer,Double> scores=new HashMap<>();for(Fighter p:players.values())if(!p.left)scores.merge(p.team,(p.alive?1_000:0)+p.hp,Double::sum);
            double best=scores.values().stream().mapToDouble(Number::doubleValue).max().orElse(0);scores.forEach((team,score)->{if(score==best)winners.add(team);});
        }
        for(Fighter p:players.values()){if(gameMode.equals("team"))p.placement=winners.contains(p.team)?1:2;else if(p.alive)p.placement=1;if(p.alive){p.survived=elapsed;p.telemetry.finish(p,elapsed);stop(p);}}
    }
    synchronized Object view(UUID you,long now,boolean roster){
        Fighter me=member(you),observer=me;
        if(!me.alive)observer=players.values().stream().filter(p->p.alive&&!p.left&&sameTeam(me,p)).findFirst().orElseGet(()->players.values().stream().filter(p->p.alive&&!p.left).findFirst().orElse(me));
        Fighter eye=observer;List<Object> rows=new ArrayList<>();
        for(Fighter p:players.values()){
            boolean own=p.id.equals(you),teammate=sameTeam(me,p),seen=own||teammate||!phase.equals("playing")||p.id.equals(eye.id)||(p.alive&&Math.hypot(p.x-eye.x,p.z-eye.z)<90&&visible(eye,p));
            Map<String,Object> row=map("id",p.id,"name",p.name,"team",p.team,"alive",p.alive,"bot",p.bot,"connected",p.connected(),"ready",p.ready,"reconnectMs",!p.connected()&&!p.left?Math.max(0,30_000-(now-p.detachedAt)):0,"visible",seen&&!p.left,"placement",p.placement);
            if(seen){row.putAll(map("x",p.x,"y",BattleTerrain.height(p.x,p.z),"z",p.z,"yaw",p.yaw,"pitch",p.pitch,"weapon",p.gun()==null?null:p.gun().view(),"reloadMs",Math.max(0,p.reloadUntil-now),"healMs",Math.max(0,p.healUntil-now)));}
            if(seen)row.putAll(map("crouched",p.crouched,"prone",p.prone,"sprinting",BattleLocomotion.sprint(p),"lift",p.lift,"vault",p.vault==null?null:p.vault.view()));
            if(own||p.id.equals(eye.id))row.putAll(map("hp",p.hp,"guns",Arrays.stream(p.guns).map(g->g==null?null:g.view()).toList(),"slot",p.slot,"ammo",new LinkedHashMap<>(p.ammo),"heals",p.heals,"kills",p.kills,"damage",Math.round(p.damage),"ack",p.processedSeq,"reloadMs",Math.max(0,p.reloadUntil-now),"healMs",Math.max(0,p.healUntil-now),"difficulty",difficulty));
            else if(teammate)row.put("hp",p.hp);
            if(practice&&!me.alive&&p==eye&&p.bot&&bots!=null)row.put("botIntent",bots.intent(p));
            if(roster)row.putAll(map("art",p.art,"look",p.look));rows.add(row);
        }
        List<Map<String,Object>> events=new ArrayList<>(me.events);me.events.clear();
        List<Object> audible=new ArrayList<>();
        for(var e:soundEvents){
            if(((Number)e.get("at")).doubleValue()<elapsed-.8||Objects.equals(e.get("actor"),you))continue;
            String kind=(String)e.get("kind"),category=(String)e.get("category");
            var heard=BattleAcoustics.hear(eye.x,eye.z,((Number)e.get("x")).doubleValue(),((Number)e.get("z")).doubleValue(),kind,category,(String)e.get("stepMode"));
            if(heard!=null)audible.add(map("id",e.get("id"),"at",e.get("at"),"kind",kind,"category",category,"bearing",heard.bearing(),"gain",heard.gain(),"occluded",heard.occluded(),"distanceBand",heard.distance()<12?"near":heard.distance()<30?"mid":"far","self",Objects.equals(e.get("actor"),eye.id)));
        }
        List<Object> effects=new ArrayList<>();
        for(var e:worldEvents){
            double x=((Number)e.get("x")).doubleValue(),z=((Number)e.get("z")).doubleValue(),y=((Number)e.get("y")).doubleValue();
            if(((Number)e.get("at")).doubleValue()<elapsed-1.0||Math.hypot(x-eye.x,z-eye.z)>90)continue;
            boolean own=Objects.equals(e.get("actor"),you)||Objects.equals(e.get("target"),you);
            if(own){effects.add(e);continue;}
            double[] from={eye.x,BattleLocomotion.eye(eye),eye.z},to={x,y+.04,z};
            if(BattleRules.clearSight(from,to,.999))effects.add(e);
        }
        boolean terminal=!me.alive||phase.equals("finished");
        Map<String,Object> result=map("ruleVersion",BattleRules.DATA.path("version").asText(),"difficulty",difficulty,"id",id,"mapVersion",BattleTerrain.VERSION,"you",you,"observer",eye.id,"host",host,"practice",practice,"phase",phase,"elapsed",elapsed,"duration",480*scale,"countdown",Math.max(0,(startsAt-now)/1000.0),"queueIn",Math.max(0,45-(now-created)/1000.0),"players",rows,"rosterVersion",rosterVersion,"zone",BattleRules.zone(elapsed,scale),"zoneCenter",zoneCenter(),"nextZone",nextZone(),"supplyIn",Arrays.stream(new int[]{150,270}).mapToDouble(at->at*scale-elapsed).filter(v->v>0).min().orElse(-1),"supplyCount",supplies.size(),"loot",loot.stream().filter(i->Math.hypot(i.x-eye.x,i.z-eye.z)<45).map(Item::view).toList(),"bullets",bullets.stream().filter(b->Math.hypot(b.x-eye.x,b.z-eye.z)<90&&(Objects.equals(b.owner,you)||Objects.equals(b.owner,eye.id)||visibleProjectile(eye,b))).map(Bullet::view).toList(),"audio",audible,"recap",terminal?BattleDamageRecap.view(me):null,"effects",effects,"events",events);
        if(terminal)result.put("telemetry",me.telemetry.view(me,elapsed));
        if(phase.equals("finished")&&endReason!=null)result.put("endReason",endReason);
        if(adminEnd!=null||phase.equals("finished")&&(ALL_LEFT.equals(endReason)||BattleStore.SERVER_STOP.equals(endReason)))result.put("aborted",true);
        result.putAll(lobbyDetails());if(joinCode!=null)result.put("joinCode",joinCode);return result;
    }
    Map<String,Object> lobbyDetails(){
        var lobby=map("roomName",roomName,"lobbyMode",lobbyMode,"gameMode",gameMode,"visibility",visibility,"minPlayers",manualStart?2:4,"maxPlayers",8,"capacity",8,"connectedCount",players.values().stream().filter(Fighter::connected).count(),"readyCount",players.values().stream().filter(p->p.connected()&&p.ready&&!p.left).count(),"canStart",canStart(pendingFill()),"startReason",startReason(pendingFill()),"reconnectGraceSeconds",30,"aiFill",aiFill);
        if(fps!=null){lobby.put("combatEngine","fps");lobby.put("mapId",fps.mapId);lobby.put("loadingId",fps.loadingId);lobby.put("loadedCount",fps.loadedCount);lobby.put("loadingTotal",players.values().stream().filter(p->!p.bot).count());}
        return lobby;
    }
    /**
     * 관리자 목록 한 줄 (A-1). 방 정보 · 단계 · 인원 · 경과 · 안전 구역 · tick 만. 참가 코드 · 채팅 · 그림 · look · 위치는 넣지 않는다.
     * node = 이 프로세스 색, resultSaved = 대전 결과 저장 여부 (서비스가 안다)
     */
    synchronized Map<String,Object> adminSummary(long now,String node,boolean resultSaved){
        int humans=0,bots=0,connected=0,alive=0,left=0;
        for(Fighter p:players.values()){
            if(p.bot)bots++;else{humans++;if(p.socket!=null)connected++;}
            if(p.alive&&!p.left)alive++;if(p.left)left++;
        }
        double limit=480*scale;
        Map<String,Object> out=map("id",id,"node",node==null?"":node,"practice",practice,"lobbyMode",lobbyMode,"gameMode",gameMode,"visibility",visibility,"roomName",roomName,
            "phase",phase,"humans",humans,"bots",bots,"connected",connected,"alive",alive,"left",left,
            "elapsedSec",phase.equals("waiting")?Math.max(0,(now-created)/1000.0):elapsed,"limitSec",limit,"zone",adminZone(),
            "tick",map("lastMs",tickNanosLast/1e6,"maxMs10s",tickNanosMax/1e6,"backlogMs",phase.equals("playing")?Math.max(0,now-lastStep-50):0),
            "resultSaved",resultSaved,"adminEnd",adminEnd==null?null:adminEnd.view());
        return out;
    }
    /**
     * 안전 구역: elapsed 가 속한 줄 번호(1부터, 9단계) · 지금 반경 · 다음 수축이 끝난 뒤 반경 · 다음 수축까지 초.
     * 지금 줄이 멈춤(from==to)이면 이 줄 끝까지 남은 초 · 다음 줄의 to, 줄어드는 중이면 0 · 이 줄의 to
     */
    Map<String,Object> adminZone(){
        JsonNode rows=BattleRules.DATA.path("zone");int stages=rows.size(),stage=stages;double nextRadius=0,shrinkIn=0;
        for(int i=0;i<stages;i++){
            JsonNode row=rows.get(i);double end=row.path("end").asDouble()*scale;
            if(elapsed<=end){
                stage=i+1;boolean hold=row.path("from").asDouble()==row.path("to").asDouble();
                JsonNode next=hold&&i+1<stages?rows.get(i+1):row;
                nextRadius=next.path("to").asDouble()*scale;shrinkIn=hold&&i+1<stages?Math.max(0,end-elapsed):0;break;
            }
        }
        return map("stage",stage,"stages",stages,"radius",BattleRules.zone(elapsed,scale)[0],"nextRadius",nextRadius,"shrinkInSec",shrinkIn);
    }
    /** 관리자 상세 (A-1) = 요약 + 참가자. 위치 · 탄약 · 채팅 · 그림은 넣지 않는다 */
    synchronized Map<String,Object> adminDetail(long now,String node,boolean resultSaved){
        Map<String,Object> out=adminSummary(now,node,resultSaved);List<Object> rows=new ArrayList<>();
        for(Fighter p:players.values())rows.add(map("playerId",p.id,"name",p.name,"team",p.team,"bot",p.bot,"alive",p.alive,"left",p.left,"connected",p.connected(),
            "reconnectMs",!p.connected()&&!p.left?Math.max(0,30_000-(now-p.detachedAt)):0,"hp",p.hp,"kills",p.kills,"damage",Math.round(p.damage),"placement",p.placement,
            "lastInputAgoMs",p.bot||p.inputAt<=0?null:Math.max(0,now-p.inputAt),"ready",p.ready));
        out.put("players",rows);return out;
    }
    synchronized Object summary(){Map<String,Object> result=map("id",id,"name",roomName,"count",players.size(),"host",host,"created",created);result.putAll(lobbyDetails());return result;}
    static boolean visible(Fighter a,Fighter b){return BattleHitboxes.visiblePoint(a,b)!=null;}
    static boolean visibleProjectile(Fighter eye,Bullet b){return BattleRules.clearSight(new double[]{eye.x,BattleLocomotion.eye(eye),eye.z},new double[]{b.x,b.y,b.z},1-1e-9);}
    static boolean visible(double x,double z,double tx,double tz){return BattleRules.clearSight(new double[]{x,BattleTerrain.height(x,z)+1.25,z},new double[]{tx,BattleTerrain.height(tx,tz)+1.25,tz},1);}
    boolean sameTeam(Fighter a,Fighter b){return gameMode.equals("team")&&a!=null&&b!=null&&a.team>0&&a.team==b.team;}
    Fighter member(UUID id){Fighter p=players.get(id);require(p!=null,"참가 중인 방이 아니에요");return p;}
    static void stop(Fighter p){p.ix=p.iz=0;p.fire=false;p.fireIntent=null;p.sprintWanted=false;p.inputAt=0;}
    static void require(boolean yes,String message){if(!yes)throw new IllegalArgumentException(message);}
    static Map<String,Object> map(Object... values){Map<String,Object> m=new LinkedHashMap<>();for(int i=0;i<values.length;i+=2)m.put((String)values[i],values[i+1]);return m;}
}

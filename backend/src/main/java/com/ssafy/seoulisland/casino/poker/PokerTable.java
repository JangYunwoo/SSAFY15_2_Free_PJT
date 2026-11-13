package com.ssafy.seoulisland.casino.poker;

import java.util.*;

/** In-memory, server-owned no-limit hold'em table. 참가 금액은 CasinoEscrow에 예치하고 정산한다. */
final class PokerTable {
    static final int STACK=100, SMALL=1, BIG=2;
    static final long TURN_MS=30_000;
    final UUID id=UUID.randomUUID();
    String name;
    final Random random;
    final boolean solo;
    int rounds, stack;
    String currency="COIN",handCurrency="COIN";
    record Settings(String name,int rounds,int buyIn,String currency) {}
    Settings nextSettings;
    int setNumber=1, roundInSet;
    boolean setComplete;
    boolean confirming, closing;
    final List<Map<String,Object>> settlements=new ArrayList<>();
    final List<Seat> seats=new ArrayList<>();
    record Spectator(UUID id,String name,long chatJoinedAfter) {}
    final Map<UUID,Spectator> spectators=new LinkedHashMap<>();
    final Set<UUID> setEntrants=new HashSet<>();
    final List<Integer> board=new ArrayList<>(), deck=new ArrayList<>();
    final Set<UUID> pending=new HashSet<>();
    final List<Map<String,Object>> awards=new ArrayList<>();
    final Deque<Map<String,Object>> chat=new ArrayDeque<>();
    long chatSequence;
    UUID host;
    String phase="waiting",street="preflop",message="두 명 이상 모이면 방장이 시작할 수 있어요";
    int dealer=-1,turn=-1,currentBet,minRaise=BIG,hand,confirmedHand;
    boolean revealed;
    long revision,lastActivity,deadline;
    static final class Seat {
        final UUID id; final String name;
        final long chatJoinedAfter;
        UUID session=UUID.randomUUID();
        int chips=STACK,bet,total,lastActBet=-1;
        boolean folded,inHand,left,bot;
        String lastAction="";
        int actionAmount;
        boolean automatic;
        /** 칩 escrow (S8): 원장 키 (null = 원장 없음 · 이미 정산) · 마지막 확정 칩 (판이 끝날 때) */
        String escrow;
        boolean settling;
        int confirmed=STACK;
        final List<Integer> cards=new ArrayList<>();
        Seat(UUID id,String name,long chatJoinedAfter){this.id=id;this.name=name;this.chatJoinedAfter=chatJoinedAfter;}
    }
    PokerTable(String name,Random random,long now){this(name,random,now,false);}
    PokerTable(String name,Random random,long now,boolean solo){this(name,random,now,solo,3,STACK);}
    PokerTable(String name,Random random,long now,boolean solo,int rounds,int stack){
        require(List.of(1,3,5).contains(rounds),"라운드는 1, 3, 5 중 선택해 주세요");
        require(List.of(100,200,500,1000).contains(stack),"참가 금액은 100, 200, 500, 1000 중 선택해 주세요");
        this.name=name;this.random=random;this.solo=solo;this.rounds=rounds;this.stack=stack;lastActivity=now;
    }
    void addBot(String name,long now){require(solo&&phase.equals("waiting")&&seats.size()<6,"AI를 추가할 수 없어요");Seat bot=new Seat(UUID.randomUUID(),name,chatSequence);bot.bot=true;bot.chips=stack;bot.confirmed=stack;seats.add(bot);touch(now);}
    static void require(boolean value,String message){if(!value)throw new IllegalArgumentException(message);}
    void validateSettings(UUID who,String name,int rounds,int buyIn){
        member(who);require(who.equals(host),"방장만 방 설정을 변경할 수 있어요");
        String title=name==null?"":name.strip();require(!title.isEmpty()&&title.length()<=30,"방 이름은 1~30자까지 가능해요");
        require(List.of(1,3,5).contains(rounds),"라운드는 1, 3, 5 중 선택해 주세요");
        require(List.of(100,200,500,1000).contains(buyIn),"참가 금액은 100, 200, 500, 1000 중 선택해 주세요");
    }
    void scheduleSettings(UUID who,String name,int rounds,int buyIn,long now){
        scheduleSettings(who,name,rounds,buyIn,currency,now);
    }
    void scheduleSettings(UUID who,String name,int rounds,int buyIn,String currency,long now){
        validateSettings(who,name,rounds,buyIn);
        require(List.of("COIN","LOUNGE_CHIP").contains(currency),"재화를 선택해 주세요");
        nextSettings=new Settings(name.strip(),rounds,buyIn,currency);touch(now);applySettingsIfSettled(now);
    }
    void applySettingsIfSettled(long now){
        if(nextSettings==null||!setComplete||confirming||seats.stream().anyMatch(p->p.escrow!=null||p.settling))return;
        name=nextSettings.name();rounds=nextSettings.rounds();stack=nextSettings.buyIn();currency=nextSettings.currency();nextSettings=null;touch(now);
    }
    Seat member(UUID id){return seats.stream().filter(p->p.id.equals(id)&&!p.left).findFirst().orElseThrow(()->new IllegalArgumentException("먼저 게임방에 참가해 주세요"));}
    String viewerName(UUID id){Spectator spectator=spectators.get(id);return spectator!=null?spectator.name():member(id).name;}
    Map<String,Object> say(UUID who,String text,long now){
        String sender=viewerName(who);
        String message=text==null?"":text.strip();
        require(!message.isBlank()&&message.codePointCount(0,message.length())<=80&&!message.contains("\n")&&!message.contains("\r"),"채팅은 한 줄로 1~80자까지 입력해 주세요");
        Map<String,Object> line=Map.of("id",UUID.randomUUID(),"playerId",who,"name",sender,"text",message,"at",now,"sequence",++chatSequence);
        chat.addLast(line);
        while(chat.size()>30)chat.removeFirst();
        return line;
    }
    void touch(long now){revision++;lastActivity=now;}
    void join(UUID id,String name,long now){
        join(id,name,now,false);
    }
    void join(UUID id,String name,long now,boolean fromSpectator){
        if(seats.stream().anyMatch(p->p.id.equals(id)&&!p.left))return;
        require(!phase.equals("playing"),"진행 중인 판이 끝난 뒤 참가해 주세요");
        require(fromSpectator||roundInSet==0||setComplete,"세트가 끝난 뒤 참가해 주세요");
        require(!fromSpectator||setComplete||!setEntrants.contains(id),"이번 세트에 다시 참가할 수 없어요");
        require(seats.stream().noneMatch(p->p.left&&(p.escrow!=null||p.settling)),"퇴장 정산 중이에요. 잠시 뒤 참가해 주세요");
        require(seats.stream().filter(p->!p.left).count()<6,"게임방이 가득 찼어요");
        compact();Spectator spectator=spectators.get(id);Seat seat=new Seat(id,name,spectator!=null?spectator.chatJoinedAfter():chatSequence);seat.chips=setComplete?0:stack;seat.confirmed=seat.chips;seats.add(seat);if(host==null)host=id;touch(now);
    }
    void compact(){
        UUID previous=null;
        if(dealer>=0&&dealer<seats.size())for(int n=0;n<seats.size();n++){Seat p=seats.get(Math.floorMod(dealer-n,seats.size()));if(!p.left){previous=p.id;break;}}
        seats.removeIf(p->p.left&&p.escrow==null&&!p.settling);dealer=-1;for(int i=0;i<seats.size();i++)if(seats.get(i).id.equals(previous))dealer=i;
    }
    void start(UUID who,long expected,long now){
        member(who);version(expected);require(who.equals(host),"방장만 시작할 수 있어요");require(!phase.equals("playing"),"이미 진행 중이에요");
        require(!setComplete,"세트 정산 후 새 세트를 준비해 주세요");
        require(!solo||member(who).chips>0,"참가 금액을 모두 사용했어요. 새 싱글 게임을 시작해 주세요");
        require(seats.stream().filter(p->!p.left&&p.chips>0).count()>=2,"참가 금액을 가진 플레이어가 두 명 이상 필요해요");
        // Remove departed seats only between hands; preserve the dealer's place in the rotation.
        compact();
        require(seats.stream().filter(p->p.chips>0).count()>=2,"참가 금액을 가진 플레이어가 두 명 이상 필요해요");
        board.clear();deck.clear();awards.clear();pending.clear();revealed=false;
        for(int c=0;c<52;c++)deck.add(c);Collections.shuffle(deck,random);
        for(Seat p:seats){p.inHand=!p.left&&p.chips>0;if(p.inHand)setEntrants.add(p.id);p.folded=!p.inHand;p.bet=0;p.total=0;p.lastActBet=-1;p.cards.clear();p.lastAction="";p.actionAmount=0;p.automatic=false;}
        dealer=next(dealer,p->p.inHand);int count=(int)seats.stream().filter(p->p.inHand).count();
        for(int round=0;round<2;round++){int at=dealer;for(int n=0;n<count;n++){at=next(at,p->p.inHand);seats.get(at).cards.add(draw());}}
        int sb=count==2?dealer:next(dealer,p->p.inHand),bb=next(sb,p->p.inHand);
        pay(seats.get(sb),SMALL);pay(seats.get(bb),BIG);currentBet=BIG;minRaise=BIG;
        seats.get(sb).lastAction="smallblind";seats.get(sb).actionAmount=seats.get(sb).bet;
        seats.get(bb).lastAction="bigblind";seats.get(bb).actionAmount=seats.get(bb).bet;
        phase="playing";street="preflop";handCurrency=currency;hand++;roundInSet++;message="새 판이 시작됐어요 · 블라인드 "+SMALL+" / "+BIG;
        for(Seat p:seats)if(actionable(p))pending.add(p.id);
        turn=bb;advance(now);touch(now);
    }
    void version(long expected){require(revision==expected,"화면이 갱신됐어요. 현재 턴을 확인해 주세요");}
    int draw(){return deck.removeLast();}
    int next(int at,java.util.function.Predicate<Seat> test){for(int n=1;n<=seats.size();n++){int i=Math.floorMod(at+n,seats.size());if(test.test(seats.get(i)))return i;}return -1;}
    boolean live(Seat p){return p.inHand&&!p.folded;}
    boolean actionable(Seat p){return live(p)&&!p.left&&p.chips>0;}
    void pay(Seat p,int amount){int paid=Math.min(p.chips,amount);p.chips-=paid;p.bet+=paid;p.total+=paid;}
    boolean canRaise(Seat p){return (p.lastActBet<0||currentBet-p.lastActBet>=minRaise)&&seats.stream().anyMatch(q->q!=p&&actionable(q));}
    void act(UUID who,long expected,String action,Integer amount,long now){
        Seat p=member(who);version(expected);require(phase.equals("playing")&&turn>=0&&seats.get(turn)==p,"지금은 내 차례가 아니에요");
        require(now<deadline,"제한 시간이 지났어요");
        int call=Math.max(0,currentBet-p.bet),beforeBet=p.bet;
        switch(action==null?"":action){
            case "fold" -> p.folded=true;
            case "check" -> require(call==0,"콜하거나 폴드해 주세요");
            case "call" -> {require(call>0,"체크할 수 있어요");pay(p,call);}
            case "raise", "allin" -> {
                int target="allin".equals(action)?p.bet+p.chips:amount==null?-1:amount;
                require(target>p.bet&&target<=p.bet+p.chips,"베팅 금액을 확인해 주세요");
                if(target>currentBet){
                    require(canRaise(p),"지금은 추가 레이즈를 할 수 없어요");int increase=target-currentBet;
                    require(increase>=minRaise||target==p.bet+p.chips,"최소 레이즈 금액 이상을 선택해 주세요");
                    if(increase>=minRaise)minRaise=increase;
                    currentBet=target;pay(p,target-p.bet);
                    for(Seat other:seats)if(other!=p&&actionable(other)&&other.bet<currentBet)pending.add(other.id);
                }else{require("allin".equals(action),"현재 베팅보다 높게 레이즈해 주세요");pay(p,target-p.bet);}
            }
            default -> throw new IllegalArgumentException("지원하지 않는 행동이에요");
        }
        p.lastActBet=currentBet;pending.remove(p.id);
        p.lastAction=action;p.actionAmount=action.equals("raise")||action.equals("allin")?p.bet:p.bet-beforeBet;p.automatic=false;
        message=p.name+" · "+switch(action){case "fold"->"폴드";case "check"->"체크";case "call"->"콜";case "raise"->"레이즈 "+p.bet;default->"올인";};
        advance(now);touch(now);
    }
    void advance(long now){
        if(seats.stream().filter(this::live).count()==1){finish(false);return;}
        pending.removeIf(id->seats.stream().noneMatch(p->p.id.equals(id)&&actionable(p)));
        List<Seat> able=seats.stream().filter(this::actionable).toList();
        if(able.size()==1&&able.getFirst().bet>=currentBet)pending.clear();
        if(!pending.isEmpty()){turn=next(turn,p->pending.contains(p.id));deadline=now+TURN_MS;return;}
        while(true){
            if(street.equals("river")){finish(true);return;}
            draw(); // burn before each community street
            if(street.equals("preflop")){street="flop";for(int i=0;i<3;i++)board.add(draw());}
            else {street=street.equals("flop")?"turn":"river";board.add(draw());}
            currentBet=0;minRaise=BIG;
            for(Seat p:seats){p.bet=0;p.lastActBet=-1;if(actionable(p))pending.add(p.id);}
            if(able.size()>1){turn=dealer;turn=next(turn,p->pending.contains(p.id));deadline=now+TURN_MS;return;}
            pending.clear(); // no contested betting remains: run out all-in board
        }
    }
    void finish(boolean showdown){
        revealed=showdown;
        List<Seat> live=seats.stream().filter(this::live).toList();
        Map<UUID,Long> scores=new HashMap<>();if(showdown)for(Seat p:live){List<Integer> cards=new ArrayList<>(board);cards.addAll(p.cards);scores.put(p.id,PokerHand.best(cards));}
        SortedSet<Integer> levels=new TreeSet<>();for(Seat p:seats)if(p.total>0)levels.add(p.total);
        int previous=0,potNumber=0;Map<UUID,Integer> payouts=new LinkedHashMap<>(),prizes=new HashMap<>(),refunds=new HashMap<>();
        Map<UUID,List<String>> wonPots=new HashMap<>();
        for(int level:levels){
            int contributors=(int)seats.stream().filter(p->p.total>=level).count();
            int pot=(level-previous)*contributors;previous=level;
            List<Seat> eligible=live.stream().filter(p->p.total>=level).toList();
            boolean contested=contributors>1&&!eligible.isEmpty();String potName="";
            if(contested){potNumber++;potName=potNumber==1?"메인 팟":"사이드 팟 "+(potNumber-1);}
            // Uncalled excess, including after a player leaves, goes back to its contributor.
            if(eligible.isEmpty())eligible=seats.stream().filter(p->p.total>=level).toList();
            long best=showdown?eligible.stream().mapToLong(p->scores.getOrDefault(p.id,-1L)).max().orElse(0):0;
            List<Seat> winners=new ArrayList<>(showdown?eligible.stream().filter(p->scores.getOrDefault(p.id,-1L)==best).toList():eligible);
            winners.sort(Comparator.comparingInt(p->Math.floorMod(seats.indexOf(p)-dealer-1,seats.size())));
            for(int i=0;i<winners.size();i++){
                Seat p=winners.get(i);int prize=pot/winners.size()+(i<pot%winners.size()?1:0);p.chips+=prize;payouts.merge(p.id,prize,Integer::sum);
                if(contested){prizes.merge(p.id,prize,Integer::sum);wonPots.computeIfAbsent(p.id,k->new ArrayList<>()).add(!showdown?"폴드 승리":potName+(winners.size()>1?" 공동 승리":" 승리"));}
                else refunds.merge(p.id,prize,Integer::sum);
            }
        }
        for(Seat p:seats)if(payouts.containsKey(p.id))awards.add(Map.of("id",p.id,"name",p.name,"amount",payouts.get(p.id),
            "hand",showdown&&scores.containsKey(p.id)?PokerHand.name(scores.get(p.id)):prizes.containsKey(p.id)?"폴드 승리":"미콜 금액 반환",
            "winner",prizes.getOrDefault(p.id,0)>0,"prize",prizes.getOrDefault(p.id,0),"refund",refunds.getOrDefault(p.id,0),"pots",List.copyOf(wonPots.getOrDefault(p.id,List.of()))));
        // Names are supplied by the server; React renders them as text.
        message=showdown?"쇼다운 · 승자가 팟을 가져갑니다":"모두 폴드 · 남은 플레이어가 승리했어요";
        phase="showdown";turn=-1;deadline=0;pending.clear();
        if(roundInSet>=rounds||seats.stream().filter(p->!p.left&&p.chips>0).count()<2)completeSet();
    }
    void completeSet(){
        if(setComplete)return;
        setComplete=true;settlements.clear();
        for(Seat p:seats)if(!p.left){long fee=com.ssafy.seoulisland.casino.CasinoDealerFee.amount(stack,p.chips);
            settlements.add(Map.of("id",p.id,"name",p.name,"buyIn",stack,"gross",p.chips,"profit",p.chips-stack,"fee",fee,"payout",p.chips-fee,"currency",currency));}
    }
    void resetSet(Set<UUID> funded,long now){
        require(setComplete,"아직 세트가 끝나지 않았어요");
        setNumber++;roundInSet=0;setComplete=false;handCurrency=currency;settlements.clear();setEntrants.clear();
        for(Seat p:seats)if(!p.left){p.chips=funded.contains(p.id)?stack:0;p.confirmed=p.chips;p.inHand=false;p.cards.clear();p.bet=0;p.total=0;}
        board.clear();awards.clear();phase="waiting";touch(now);
    }
    void leave(UUID id,long now){
        Seat p=member(id);p.left=true;
        if(phase.equals("playing")&&p.inHand){p.folded=true;p.lastAction="fold";p.actionAmount=0;pending.remove(id);int old=turn;if(old>=0&&seats.get(old)==p||seats.stream().filter(this::live).count()<=1)advance(now);}
        if(id.equals(host))host=seats.stream().filter(q->!q.left&&!q.bot).map(q->q.id).findFirst().orElse(null);touch(now);
        if(!phase.equals("playing")&&roundInSet>0&&seats.stream().filter(q->!q.left&&q.chips>0).count()<2)completeSet();
    }
    void tick(long now){
        if(!phase.equals("playing")||turn<0)return;
        Seat p=seats.get(turn);
        if(now>=deadline){if(p.bet<currentBet)p.folded=true;p.lastActBet=currentBet;pending.remove(p.id);p.lastAction=p.folded?"fold":"check";p.actionAmount=0;p.automatic=true;message=p.name+" · 시간 초과 "+(p.folded?"폴드":"체크");advance(now);touch(now);return;}
        if(p.bot&&now>=deadline-TURN_MS+1200){
            var choice=PokerBot.choose(List.copyOf(p.cards),List.copyOf(board),p.chips,p.bet,currentBet,minRaise,canRaise(p),seats.stream().mapToInt(q->q.total).sum(),random);
            act(p.id,revision,choice.kind(),choice.amount(),now);
        }
    }
    Map<String,Object> summary(){Map<String,Object> out=new LinkedHashMap<>(Map.of("id",id,"name",name,"count",seats.stream().filter(p->!p.left).count(),"capacity",6,"phase",phase,"solo",solo,"rounds",rounds,"buyIn",stack,"setComplete",setComplete,"canJoin",!confirming&&!phase.equals("playing")&&(roundInSet==0||setComplete)&&seats.stream().noneMatch(p->p.left&&(p.escrow!=null||p.settling))));out.put("currency",currency);return out;}
    Map<String,Object> view(UUID who,long now){
        Spectator spectator=spectators.get(who);Seat me=spectator==null?member(who):null;Map<String,Object> result=new LinkedHashMap<>(summary());
        result.put("spectating",spectator!=null);result.put("spectatorCount",spectators.size());
        result.put("canTakeSeat",spectator!=null&&!phase.equals("playing")&&!confirming&&seats.stream().filter(p->!p.left).count()<6&&seats.stream().noneMatch(p->p.left&&(p.escrow!=null||p.settling))&&(setComplete||!setEntrants.contains(who)));
        result.put("host",host);result.put("me",who);result.put("revision",revision);result.put("hand",hand);result.put("street",street);
        result.put("board",List.copyOf(board));result.put("pot",phase.equals("playing")?seats.stream().mapToInt(p->p.total).sum():0);
        result.put("myHand",me==null?null:PokerHand.describe(board,me.cards));
        result.put("turn",turn<0?null:seats.get(turn).id);result.put("seconds",Math.max(0,(deadline-now+999)/1000));
        result.put("message",message);result.put("awards",List.copyOf(awards));
        result.put("setNumber",setNumber);result.put("roundInSet",roundInSet);result.put("setComplete",setComplete);result.put("settlements",List.copyOf(settlements));
        result.put("handCurrency",hand>0?handCurrency:currency);
        result.put("nextSettings",nextSettings==null?null:Map.of("name",nextSettings.name(),"rounds",nextSettings.rounds(),"buyIn",nextSettings.buyIn(),"currency",nextSettings.currency()));
        result.put("settlementPending",confirming||seats.stream().anyMatch(p->p.settling||(setComplete||p.left)&&p.escrow!=null));
        long joinedAfter=me==null?spectator.chatJoinedAfter():me.chatJoinedAfter;
        result.put("chat",chat.stream().filter(line->(Long)line.get("sequence")>joinedAfter).toList());
        result.put("players",seats.stream().map(p->{Map<String,Object> row=new LinkedHashMap<>();row.put("id",p.id);row.put("name",p.name);row.put("bot",p.bot);row.put("chips",p.chips);row.put("bet",p.bet);row.put("folded",p.folded);row.put("left",p.left);row.put("inHand",p.inHand);row.put("dealer",seats.indexOf(p)==dealer);
            row.put("lastAction",p.lastAction);row.put("actionAmount",p.actionAmount);row.put("automatic",p.automatic);
            boolean open=phase.equals("showdown")&&revealed&&live(p);
            boolean reveal=me!=null&&p.id.equals(who)||open;row.put("cards",reveal?List.copyOf(p.cards):List.of());row.put("cardCount",p.cards.size());
            row.put("showdownHand",open?PokerHand.describe(board,p.cards):null);return row;}).toList());
        if(me==null){result.put("actions",null);return result;}
        boolean own=phase.equals("playing")&&turn>=0&&seats.get(turn)==me;
        int call=Math.max(0,currentBet-me.bet);result.put("actions",Map.of("own",own,"call",Math.min(call,me.chips),"check",call==0,"canRaise",own&&canRaise(me)&&me.chips+me.bet>currentBet,"allin",own&&(me.chips+me.bet<=currentBet||canRaise(me)),"min",currentBet+minRaise,"max",me.chips+me.bet,"minimumBet",BIG));
        return result;
    }
}

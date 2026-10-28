package com.ssafy.seoulisland.survival;

import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 싱글 클라이언트와 같은 shared/survival-rewards.json을 사용하는 서버 보상 규칙. */
final class SurvivalRewards {
    record Card(String id, String kind, String rarity, int level, String source) {
        Card(String id,String kind,String rarity,int level){this(id,kind,rarity,level,"level");}
    }
    static final JsonNode RULES;
    static {
        try (var input = SurvivalRewards.class.getResourceAsStream("/survival-rewards.json")) {
            if (input == null) throw new IllegalStateException("보상 설정이 없어요");
            RULES = JsonMapper.builder().build().readTree(input);
        } catch (Exception ex) { throw new ExceptionInInitializerError(ex); }
    }
    static JsonNode tier(String rarity) {
        for (JsonNode t : RULES.path("tiers")) if (t.path("id").asText().equals(rarity)) return t;
        throw new IllegalArgumentException("잘못된 보상 등급");
    }
    static int rank(Card card) { return switch(card.rarity()) { case "legendary" -> 2; case "rare" -> 1; default -> 0; }; }
    static JsonNode weights(int level) {
        JsonNode result=RULES.path("bands").get(0).path("weights");
        for (JsonNode band : RULES.path("bands")) if (level>=band.path("minLevel").asInt()) result=band.path("weights");
        return result;
    }
    static List<String> available(SurvivalMatch.Fighter p) {
        List<String> pool=new ArrayList<>(List.of("power"));
        for(String kind:List.of("crit","range","dash","sustain"))if(growth(p,kind)<5)pool.add(kind);
        if(p.maxHp<10||p.hp<p.maxHp)pool.add("heal");
        if(p.burst<5)pool.add("burst");if(p.pellets<5)pool.add("pellets");if(p.rate<2.5)pool.add("haste");if(p.speed<1.7)pool.add("speed");
        if(p.pierce>0)pool.add("pierce");if(p.ricochet>0)pool.add("ricochet");if(p.blast>0)pool.add("blast");
        return pool;
    }
    static List<Card> roll(SurvivalMatch.Fighter p,int level,Random random) {
        List<String> pool=available(p);List<Card> cards=new ArrayList<>();JsonNode weights=weights(level);
        while(!pool.isEmpty()&&cards.size()<3) {
            String kind=pool.remove((int)(random.nextDouble()*pool.size()));double roll=random.nextDouble()*100;
            String rarity=roll<weights.get(0).asInt()?"common":roll<weights.get(0).asInt()+weights.get(1).asInt()?"rare":"legendary";
            cards.add(new Card(UUID.randomUUID().toString(),kind,rarity,level));
        }
        if(level%5==0&&cards.stream().allMatch(c->rank(c)==0)){Card first=cards.getFirst();cards.set(0,new Card(first.id(),first.kind(),"rare",level));}
        return List.copyOf(cards);
    }
    static List<Card> boss(SurvivalMatch.Fighter p){return List.of("pierce","ricochet","blast").stream().map(kind->new Card(UUID.randomUUID().toString(),kind,"legendary",p.level,"boss")).toList();}
    static int growth(SurvivalMatch.Fighter p,String kind){return switch(kind){case "crit"->p.crit;case "range"->p.range;case "dash"->p.dash;case "sustain"->p.sustain;default->0;};}
    static double extra(String key){return RULES.path("extras").path(key).asDouble();}
    static int sustainNeed(SurvivalMatch.Fighter p){return (int)Math.max(extra("sustainMin"),extra("sustainBase")-extra("sustainReduction")*p.sustain);}
    static void apply(SurvivalMatch.Fighter p,Card card) {
        JsonNode t=tier(card.rarity());
        int gain=rank(card)+1;
        switch(card.kind()) {
            case "crit" -> p.crit=Math.min(5,p.crit+gain);
            case "range" -> p.range=Math.min(5,p.range+gain);
            case "dash" -> p.dash=Math.min(5,p.dash+gain);
            case "sustain" -> p.sustain=Math.min(5,p.sustain+gain);
            case "pierce" -> p.pierce+=card.source().equals("boss")?1:rank(card)+1;
            case "ricochet" -> p.ricochet+=card.source().equals("boss")?1:rank(card)+1;
            case "blast" -> p.blast+=card.source().equals("boss")?1:rank(card)+1;
            case "power" -> p.damage*=1+t.path("power").asDouble();
            case "heal" -> {p.maxHp=Math.min(10,p.maxHp+t.path("maxHp").asInt());p.hp=Math.min(p.maxHp,p.hp+t.path("heal").asInt());}
            case "burst" -> {p.burst=Math.min(5,p.burst+t.path("burst").asInt());p.damage*=1+t.path("shotPower").asDouble();}
            case "pellets" -> {p.pellets=Math.min(5,p.pellets+t.path("pellets").asInt());p.damage*=1+t.path("shotPower").asDouble();}
            case "haste" -> p.rate=Math.min(2.5,p.rate*(1+t.path("haste").asDouble()));
            case "speed" -> p.speed=Math.min(1.7,p.speed+t.path("speed").asDouble());
            default -> throw new IllegalArgumentException("잘못된 강화");
        }
    }
}

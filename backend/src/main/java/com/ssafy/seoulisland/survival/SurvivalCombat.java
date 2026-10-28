package com.ssafy.seoulisland.survival;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
final class SurvivalCombat {
 static final JsonNode RULES;
 static {try(var input=SurvivalCombat.class.getResourceAsStream("/survival-combat.json")){if(input==null)throw new IllegalStateException("전투 설정이 없어요");RULES=JsonMapper.builder().build().readTree(input);}catch(Exception ex){throw new ExceptionInInitializerError(ex);}}
 static double bulletRadius(){return RULES.path("bulletRadius").asDouble();}
 static double height(SurvivalMatch.Mob m,double elapsed){return SurvivalBoss.isBoss(m)?1.2:RULES.path("bodyHeight").asDouble()+Math.sin(elapsed*RULES.path("bobSpeed").asDouble()+m.id)*RULES.path("bobHeight").asDouble();}
}

package com.ssafy.seoulisland.survival;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Co-op layout shared with the rendered arena; solo keeps its original layout. */
final class SurvivalArena {
    static final double HALF, SPAWN_RADIUS, BOSS_SPAWN_RADIUS;
    static final double[][] COVER;
    static {
        try(var input=SurvivalArena.class.getResourceAsStream("/survival-arena.json")) {
            if(input==null)throw new IllegalStateException("서바이벌 맵 설정이 없어요");
            JsonNode rules=JsonMapper.builder().build().readTree(input);
            HALF=rules.path("half").asDouble();SPAWN_RADIUS=rules.path("spawnRadius").asDouble();BOSS_SPAWN_RADIUS=rules.path("bossSpawnRadius").asDouble();
            var covers=rules.path("covers");COVER=new double[covers.size()][2];
            for(int i=0;i<covers.size();i++){COVER[i][0]=covers.get(i).get(0).asDouble();COVER[i][1]=covers.get(i).get(1).asDouble();}
        }catch(Exception ex){throw new ExceptionInInitializerError(ex);}
    }
}

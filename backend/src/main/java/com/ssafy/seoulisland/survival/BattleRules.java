package com.ssafy.seoulisland.survival;

import java.io.InputStream;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Server and browser consume the same versioned category/map contract. Art never enters it. */
final class BattleRules {
    static final JsonNode DATA;
    static {
        try (InputStream in = BattleRules.class.getResourceAsStream("/battle-rules.json")) {
            if (in == null) throw new IllegalStateException("battle-rules.json is missing");
            DATA = new JsonMapper().readTree(in);
        } catch (Exception e) { throw new ExceptionInInitializerError(e); }
    }
    static JsonNode category(String id) {
        JsonNode value = DATA.path("categories").path(id);
        SurvivalMatch.require(value.isObject(), "알 수 없는 총 카테고리예요");
        return value;
    }
    static double stat(String id, String key) { return category(id).path(key).asDouble(); }
    static double[] zone(double elapsed, double scale) {
        for (JsonNode row : DATA.path("zone")) {
            double start = row.path("start").asDouble()*scale, end = row.path("end").asDouble()*scale;
            if (elapsed <= end) {
                double t = Math.clamp((elapsed-start)/Math.max(.001,end-start),0,1);
                return new double[]{(row.path("from").asDouble()+(row.path("to").asDouble()-row.path("from").asDouble())*t)*scale,row.path("damage").asDouble(),Math.max(0,end-elapsed)};
            }
        }
        return new double[]{0,30,0};
    }
    static boolean walkable(double x,double z) {
        if (Math.abs(x)>109.5 || Math.abs(z)>109.5) return false;
        return !BattleObstacles.blocked(x,z);
    }
    /** Earliest segment/AABB intersection, including start-inside and parallel segments. */
    static double hit(double[] a,double[] b,double[] lo,double[] hi) {
        double enter=0,exit=1;
        for(int i=0;i<3;i++) {
            double d=b[i]-a[i];
            if(Math.abs(d)<1e-9){if(a[i]<lo[i]||a[i]>hi[i])return Double.POSITIVE_INFINITY;continue;}
            double t1=(lo[i]-a[i])/d,t2=(hi[i]-a[i])/d;
            enter=Math.max(enter,Math.min(t1,t2));exit=Math.min(exit,Math.max(t1,t2));
            if(enter>exit)return Double.POSITIVE_INFINITY;
        }
        return enter;
    }
    static double coverHit(double[] a,double[] b) {
        return BattleObstacles.firstHit(a,b);
    }
    static double worldHit(double[] a,double[] b){return Math.min(coverHit(a,b),BattleTerrain.groundHit(a,b));}
    static boolean clearSight(double[] a,double[] b,double limit){return BattleObstacles.clearSight(a,b,limit)&&BattleTerrain.groundHit(a,b)>limit;}
}

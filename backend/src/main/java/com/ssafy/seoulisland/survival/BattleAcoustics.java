package com.ssafy.seoulisland.survival;

/** One audible-distance contract for people and bots, independent of visual contact. */
final class BattleAcoustics {
    record Heard(double distance,double bearing,double gain,boolean occluded) {}
    static double range(String kind,String category){
        if(kind.equals("step"))return 18;
        return switch(category){case "rifle"->70;case "shotgun"->58;default->46;};
    }
    static Heard hear(double x,double z,double sx,double sz,String kind,String category){
        return hear(x,z,sx,sz,kind,category,"walk");
    }
    static Heard hear(double x,double z,double sx,double sz,String kind,String category,String mode){
        double distance=Math.hypot(sx-x,sz-z),range=kind.equals("step")?("crouch".equals(mode)?8:"sprint".equals(mode)?26:18):range(kind,category);if(distance>range)return null;
        boolean occluded=!BattleMatch.visible(x,z,sx,sz);if(occluded&&distance>range*.6)return null;
        // Coarse direction and volume do not expose hidden source IDs or world coordinates.
        double bearing=Math.round(Math.atan2(sx-x,z-sz)/(Math.PI/8))*(Math.PI/8);
        double gain=Math.max(.08,Math.round((1-distance/range)*5)/5.0)*(occluded?.55:1);
        return new Heard(distance,bearing,gain,occluded);
    }
}

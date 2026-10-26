package com.ssafy.seoulisland.survival;

import java.util.*;

/** Recent victim-owned damage. Opponent identity and coordinates never appear on the wire. */
final class BattleDamageRecap {
    static final class Entry {
        double at,damage,distance;final long bucket;final UUID source;final String cause,weapon;
        Entry(double at,double damage,double distance,UUID source,String cause,String weapon){this.at=at;this.damage=damage;this.distance=distance;this.source=source;this.cause=cause;this.weapon=weapon;bucket=(long)Math.floor(at*2);}
    }
    static void record(BattleMatch.Fighter p,double at,double damage,BattleMatch.Fighter source,String weapon,double distance){
        if(damage<=0)return;String cause=source==null?"zone":"combat";UUID id=source==null?null:source.id;
        Entry last=p.damageLog.peekLast();
        if(last!=null&&last.bucket==(long)Math.floor(at*2)&&last.cause.equals(cause)&&last.weapon.equals(weapon)&&Objects.equals(last.source,id)){
            last.at=at;last.damage+=damage;last.distance=distance;
        }else p.damageLog.addLast(new Entry(at,damage,distance,id,cause,weapon));
        while(p.damageLog.size()>40||!p.damageLog.isEmpty()&&p.damageLog.peekFirst().at<at-12)p.damageLog.removeFirst();
    }
    static Object view(BattleMatch.Fighter p){
        double at=p.survived;
        var rows=p.damageLog.stream().filter(e->e.at>=at-12).map(e->BattleMatch.map("at",e.at,"cause",e.cause,"weapon",e.weapon,"damage",Math.round(e.damage*10)/10.0,"distance",e.cause.equals("zone")?null:Math.round(e.distance/5)*5)).toList();
        return BattleMatch.map("cause",p.alive?"survived":p.eliminationCause==null?"unknown":p.eliminationCause,"at",at,"entries",rows);
    }
}

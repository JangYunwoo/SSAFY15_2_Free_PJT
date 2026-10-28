package com.ssafy.seoulisland.survival;

import java.util.*;

/** Victim/owner-only scalar play metrics. No opponent identity, position or future circle data. */
final class BattleTelemetry {
    Double firstWeaponAt,firstCombatAt;
    String firstCategory;
    double combatDamage,zoneDamage,drySeconds;
    int shotsFired,shotsHit;
    final Set<Integer> hitVolleys=new HashSet<>();
    Map<String,Object> ended;
    final Map<String,double[]> categoryStats=new LinkedHashMap<>();
    final List<Map<String,Object>> upgrades=new ArrayList<>();
    double[] stats(String category){return categoryStats.computeIfAbsent(category,k->new double[3]);}
    void shot(String category){if(ended==null)stats(category)[0]++;}
    void dealt(String category,double damage,boolean kill){if(ended==null&&List.of("pistol","rifle","shotgun").contains(category)){var s=stats(category);s[1]+=damage;if(kill)s[2]++;}}
    void upgraded(double at,BattleMatch.Gun gun,String kind){if(ended==null&&upgrades.size()<32)upgrades.add(BattleMatch.map("at",Math.round(at*10)/10.0,"category",gun.category,"kind",kind,"level",gun.mods.get(kind)));}
    void armed(double at,String category){if(firstWeaponAt==null){firstWeaponAt=at;firstCategory=category;}}
    void combat(double at){if(firstCombatAt==null)firstCombatAt=at;}
    static boolean dry(BattleMatch.Fighter p){return Arrays.stream(p.guns).anyMatch(Objects::nonNull)&&Arrays.stream(p.guns).filter(Objects::nonNull).noneMatch(g->g.magazine>0||p.ammo.get(g.category)>0);}
    Object view(BattleMatch.Fighter p,double elapsed){
        if(ended!=null)return ended;
        return BattleMatch.map("firstWeaponAt",firstWeaponAt,"firstCategory",firstCategory,"firstCombatAt",firstCombatAt,"combatDamageTaken",Math.round(combatDamage*10)/10.0,"zoneDamageTaken",Math.round(zoneDamage*10)/10.0,"drySeconds",Math.round(drySeconds*10)/10.0,"shotsFired",shotsFired,"shotsHit",shotsHit,"cause",p.alive?"survived":p.eliminationCause,"at",p.alive?elapsed:p.survived,
            "loadout",Arrays.stream(p.guns).filter(Objects::nonNull).map(g->BattleMatch.map("category",g.category,"mods",new LinkedHashMap<>(g.mods))).toList(),
            "categories",categoryStats.entrySet().stream().map(e->BattleMatch.map("category",e.getKey(),"shots",(int)e.getValue()[0],"damage",Math.round(e.getValue()[1]*10)/10.0,"kills",(int)e.getValue()[2])).toList(),"upgrades",List.copyOf(upgrades));
    }
    @SuppressWarnings("unchecked") void finish(BattleMatch.Fighter p,double elapsed){if(ended==null)ended=new LinkedHashMap<>((Map<String,Object>)view(p,elapsed));}
}

package com.ssafy.seoulisland.survival;

import java.util.Collection;
import java.util.UUID;

/** Admission envelope derived from the 2026-10-31 production traffic experiment. */
final class BattleCapacityPolicy {
    // Units are rounded-up outbound KB/s. One-person lobbies reserve half the measured 1v1 weight.
    static final int SAFE_BUDGET=2_190;
    private static final int[] WORST_BY_PLAYERS={0,27,54,96,145,192,258,326,406};
    private static final int[][] TEAM_WEIGHTS={{},{},{0,54},{0,96},{0,145,140},{0,192,184},{0,258,243,238},{0,326,307,303},{0,406,383,371,361}};

    private BattleCapacityPolicy() {}

    static boolean canCreate(Collection<BattleMatch> rooms,int players){return score(rooms)+weight(players,0,0,"solo")<=SAFE_BUDGET;}

    static boolean canJoin(Collection<BattleMatch> rooms,BattleMatch target){
        synchronized(target){
            int one=humansOn(target,1),two=humansOn(target,2),players=activePlayers(target)+1;
            if(target.gameMode.equals("team")){if(one<=two)one++;else two++;}
            return projectedScore(rooms,target,weight(players,one,two,target.gameMode))<=SAFE_BUDGET;
        }
    }

    static boolean canChangeTeam(Collection<BattleMatch> rooms,BattleMatch target,UUID player,int team){
        synchronized(target){
            BattleMatch.Fighter fighter=target.member(player);int one=humansOn(target,1),two=humansOn(target,2);
            if(fighter.team==1)one--;else if(fighter.team==2)two--;
            if(team==1)one++;else if(team==2)two++;
            return projectedScore(rooms,target,weight(activePlayers(target),one,two,target.gameMode))<=SAFE_BUDGET;
        }
    }

    static int score(Collection<BattleMatch> rooms){int score=0;for(BattleMatch room:rooms)score+=roomWeight(room);return score;}

    static int roomWeight(BattleMatch room){
        synchronized(room){
            if(room.phase.equals("finished"))return 0;
            return weight(activePlayers(room),humansOn(room,1),humansOn(room,2),room.gameMode);
        }
    }

    private static int projectedScore(Collection<BattleMatch> rooms,BattleMatch target,int projected){return score(rooms)-roomWeight(target)+projected;}
    private static int activePlayers(BattleMatch room){return (int)room.players.values().stream().filter(player->!player.left).count();}
    private static int humansOn(BattleMatch room,int team){return (int)room.players.values().stream().filter(player->!player.left&&!player.bot&&player.team==team).count();}
    private static int weight(int players,int one,int two,String mode){
        if(players<=0)return 0;if(players>=WORST_BY_PLAYERS.length)return WORST_BY_PLAYERS[WORST_BY_PLAYERS.length-1];
        if(mode.equals("team")&&one>0&&two>0&&one+two==players)return TEAM_WEIGHTS[players][Math.min(one,two)];
        return WORST_BY_PLAYERS[players];
    }
}

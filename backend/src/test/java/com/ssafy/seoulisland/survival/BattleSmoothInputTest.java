package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleSmoothInputTest {
    BattleMatch room(){
        var r=new BattleMatch(1000,new Random(7));
        for(int i=0;i<4;i++){var id=UUID.randomUUID();r.join(id,"player"+i,new JsonMapper().readTree("{}"),null,1000);r.attach(id,"s"+i,1000);}
        r.start(1000);r.tick(4050);var p=first(r);p.x=0;p.z=100;p.guns[0]=new BattleMatch.Gun("rifle");return r;
    }
    BattleMatch.Fighter first(BattleMatch r){return r.players.values().iterator().next();}
    @Test void downUpAndLaterMouseMoveBeforeTickFiresOnceWithClickAim(){
        var r=room();var p=first(r);
        r.input(p.id,1,0,0,0,.1,true,r.lastStep);
        r.input(p.id,2,0,0,1.4,.3,false,r.lastStep+5);
        r.tick(r.lastStep+50);
        assertThat(p.gun().magazine).isEqualTo(23);assertThat(p.yaw).isEqualTo(1.4);
        var shot=r.worldEvents.stream().filter(e->e.get("type").equals("shot")).findFirst().orElseThrow();
        assertThat(shot).containsEntry("yaw",0.0).containsEntry("pitch",.1);
        r.tick(r.lastStep+50);assertThat(p.gun().magazine).isEqualTo(23);
    }
    @Test void explicitFocusCancelDropsPendingShotAndCannotBeReplayed(){
        var r=room();var p=first(r);
        r.input(p.id,1,0,0,0,0,true,r.lastStep);
        r.input(p.id,2,0,0,0,0,false,false,false,false,false,true,r.lastStep+5);
        r.input(p.id,1,0,0,0,0,true,r.lastStep+6);
        r.tick(r.lastStep+50);assertThat(p.gun().magazine).isEqualTo(24);assertThat(p.fireIntent).isNull();
    }
    @Test void blockedClickIsConsumedInsteadOfFiringAfterCooldownOrWeaponSwap(){
        var r=room();var p=first(r);p.fireAt=r.elapsed+.2;
        r.input(p.id,1,0,0,0,0,true,r.lastStep);r.input(p.id,2,0,0,0,0,false,r.lastStep+1);
        r.tick(r.lastStep+50);assertThat(p.fireIntent).isNull();
        for(int i=0;i<6;i++)r.tick(r.lastStep+50);
        assertThat(p.gun().magazine).isEqualTo(24);
        r.input(p.id,3,0,0,0,0,true,r.lastStep);p.guns[1]=new BattleMatch.Gun("pistol");
        r.action(p.id,"slot",1,"","",r.lastStep);r.tick(r.lastStep+50);
        assertThat(p.gun().magazine).isEqualTo(8);
    }
    @Test void serverTwentyHertzRetainsRifleCadenceAndStillUsesServerAmmo(){
        var r=room();var p=first(r);p.gun().magazine=1000;
        for(int i=0;i<60;i++){r.input(p.id,i,0,0,0,0,true,r.lastStep);r.tick(r.lastStep+50);}
        assertThat(1000-p.gun().magazine).isEqualTo(17);
    }
}

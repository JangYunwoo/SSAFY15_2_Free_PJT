package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.fishing.WaterMask;

class AdminTeleportTerrainTest {
    final AdminTeleportTerrain terrain=new AdminTeleportTerrain();
    final WaterMask water=new WaterMask();

    static double[] openWater() {
        var terrain=new AdminTeleportTerrain();
        for (double z=-163.5;z<187;z++) for(double x=-196.5;x<304;x++)
            if (terrain.allows(x,z,true)) return new double[]{x,z};
        throw new AssertionError("open water missing");
    }

    @Test void rejectsOutsideMapAndWalkingOnWater() {
        for(double x:new double[]{Double.NaN,Double.POSITIVE_INFINITY,-199,307,999})
            assertThat(terrain.allows(x,0,false)).isFalse();
        var p=openWater();
        assertThat(terrain.allows(p[0],p[1],false)).isFalse();
        assertThat(terrain.allows(p[0],p[1],true)).isTrue();
    }

    @Test void landAndBridgeRemainWalkableButBoatCannotSpawnOnThem() {
        boolean land=false, bridge=false, narrow=false;
        for(double z=-164.5;z<188;z++) for(double x=-197.5;x<305;x++) {
            char c=water.at(x,z);
            if((c=='.'&&!land)||(c=='b'&&!bridge)) {
                assertThat(terrain.allows(x,z,false)).isTrue();
                assertThat(terrain.allows(x,z,true)).isFalse();
                if(c=='.')land=true;else bridge=true;
            }
            if(c!='.'&&c!='b'&&!terrain.allows(x,z,true))narrow=true;
            if(land&&bridge&&narrow)return;
        }
        assertThat(land&&bridge&&narrow).isTrue();
    }
}

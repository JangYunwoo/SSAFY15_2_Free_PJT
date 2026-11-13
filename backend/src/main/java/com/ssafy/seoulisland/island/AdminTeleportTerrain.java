package com.ssafy.seoulisland.island;

import com.ssafy.seoulisland.fishing.WaterMask;

/** 관리자 순간이동의 육지/물 구분은 서버 공유 지도에서 확인한다. */
final class AdminTeleportTerrain {
    private final WaterMask water = new WaterMask();

    boolean allows(double x, double z, boolean boat) {
        if (!water.contains(x,z)) return false;
        char tile=water.at(x,z);
        if (!boat) return tile=='.' || tile=='b';
        // 처음부터 물가 또는 다리 밑에 끼지 않도록 배 주변 여유 공간까지 확인.
        for (double[] offset : new double[][] {{0,0},{1.4,0},{-1.4,0},{0,1.4},{0,-1.4}}) {
            double px=x+offset[0], pz=z+offset[1];
            char c=water.at(px,pz);
            if (!water.contains(px,pz) || c=='.' || c=='b') return false;
        }
        return true;
    }
}

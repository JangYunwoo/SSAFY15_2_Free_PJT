package com.ssafy.seoulisland.racing.multi;

/**
 * 멀티 레이스 방이 판정에 쓰는 코스 기하. 카트 트랙(순환 · 여러 바퀴 · 벽)과 서울섬 도로 코스(출발 → 결승 한 방향 · 코스 폭)를 같은 방 규칙으로 판정한다.
 *
 * <ul>
 * <li>{@code gates}: 카트는 결승선이 아닌 gate 샘플 번호, 도로는 체크포인트 샘플 번호(마지막 = 결승)</li>
 * <li>{@code project}: 지난 위치(hint) 근처 샘플만 찾아 {가장 가까운 샘플, 중심선까지 거리}</li>
 * <li>{@code crossing}: gate 선분을 진행 방향으로 지나면 1, 거꾸로면 -1, 아니면 0</li>
 * </ul>
 */
interface RoomCourse {

    String id();

    /** 샘플 수 */
    int n();

    int laps();

    int[] gates();

    /** 순환 코스(카트)인지. 아니면 출발 → 결승 한 방향(도로) */
    boolean loop();

    double[] project(double px, double pz, int hint);

    int crossing(int gateIndex, double px, double pz, double cx, double cz, int index);

    /** 출발 자리 {x, z, heading} */
    double[] gridPose(int slot);

    /** 중심선에서 이만큼 넘게 벗어난 위치는 받지 않고 되돌림 */
    double offTrack();

    /** 이 코스에서 누구도 넘을 수 없는 속도 (거리/초) */
    double speedCap();

    long durationMs();

    static RoomCourse get(String id) {
        RoomCourse kart = KartRoomTrack.get(id);
        return kart != null ? kart : RoadRoomCourse.get(id);
    }
}

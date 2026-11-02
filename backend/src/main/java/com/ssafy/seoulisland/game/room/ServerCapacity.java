package com.ssafy.seoulisland.game.room;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.IntSupplier;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 서버(arena · racing) 단위 방 한도 (1번 작업 추가할 일 1).
 *
 * <p>같은 서버의 게임은 CPU · 네트워크를 같이 쓰므로 게임별 방 수 한도만으로는 합쳐서 넘칠 수 있다. 그래서 서버마다
 * 예산 하나를 두고 게임마다 지금 쓰는 양을 더한다.
 * <ul>
 *   <li>arena = 배틀로얄 + 축구 + 서바이벌 + 오리배, racing = 카트 + 레이싱</li>
 *   <li>단위: 내보내는 데이터 양 KB/s ({@code BattleCapacityPolicy} 와 같은 단위). 예산 기본값 2,190 = 10-31 배틀로얄 운영 측정의 안전 예산</li>
 *   <li>배틀로얄은 측정한 인원 · 팀별 무게, 나머지 게임은 아직 측정 전이라 방 1개 = 54 (= 2,190 / 40 내림).
 *       → 한 게임만 있으면 예전 한도 40개 그대로, 여러 게임이 같이 차면 합계로 막힌다</li>
 *   <li>값은 환경 변수로: {@code APP_CAPACITY_ARENA_BUDGET} · {@code APP_CAPACITY_RACING_BUDGET} (0 이하 = 서버 한도 끔),
 *       {@code APP_CAPACITY_COST_SOCCER|SURVIVAL|DUCKBOAT|KART|RACING} (방 1개 무게)</li>
 * </ul>
 * 새 방(과 무게가 느는 배틀로얄 참가)만 막는다. 이미 돌던 판은 건드리지 않는다.
 */
@Component
public class ServerCapacity {

    public static final String ARENA = "arena";
    public static final String RACING = "racing";
    /** 측정 전 게임의 방 1개 기본 무게 (= 2,190 / 40 내림 → 한 게임만 있으면 예전 40개 한도 그대로) */
    public static final int DEFAULT_ROOM_COST = 54;
    public static final int DEFAULT_BUDGET = 2_190;
    public static final String FULL_CODE = "SERVER_ROOMS_FULL";
    public static final String FULL_MESSAGE = "지금 방이 꽉 찼어요. 잠시 뒤 다시 시도해 주세요";

    private static final Map<String, String> SERVER_OF = Map.of(
            "battle", ARENA, "soccer", ARENA, "survival", ARENA, "duckboat", ARENA,
            "kart", RACING, "racing", RACING);
    private static final List<String> SERVERS = List.of(ARENA, RACING);

    private final Map<String, Integer> budgets = new LinkedHashMap<>();
    private final Map<String, Integer> costs = new ConcurrentHashMap<>();
    private final Map<String, IntSupplier> usage = new ConcurrentHashMap<>();

    /** 테스트 · 직접 만들 때: 기본값 */
    public ServerCapacity() {
        this(DEFAULT_BUDGET, DEFAULT_BUDGET);
    }

    public ServerCapacity(int arenaBudget, int racingBudget) {
        budgets.put(ARENA, arenaBudget);
        budgets.put(RACING, racingBudget);
    }

    @Autowired
    public ServerCapacity(@Value("${app.capacity.arena-budget:2190}") int arenaBudget,
            @Value("${app.capacity.racing-budget:2190}") int racingBudget, Environment env) {
        this(arenaBudget, racingBudget);
        for (String game : SERVER_OF.keySet()) {
            Integer cost = env.getProperty("app.capacity.cost." + game, Integer.class);
            if (cost != null) costs.put(game, Math.max(0, cost));
        }
    }

    public static ApiProblem full() {
        return new ApiProblem(503, FULL_CODE, FULL_MESSAGE);
    }

    /** 게임이 속한 서버 (모르는 게임은 null = 서버 한도 밖) */
    public static String serverOf(String game) {
        return SERVER_OF.get(game);
    }

    /** 이 게임이 지금 쓰는 양을 알려 줄 함수 (방 허브 · 배틀로얄이 기동 때 등록) */
    public void register(String game, IntSupplier used) {
        if (serverOf(game) != null) usage.put(game, used);
    }

    /** 측정 전 게임의 방 1개 무게 */
    public int roomCost(String game) {
        return costs.getOrDefault(game, DEFAULT_ROOM_COST);
    }

    /** 테스트: 방 1개 무게 바꾸기 */
    void roomCost(String game, int cost) {
        costs.put(game, cost);
    }

    public int budget(String server) {
        return budgets.getOrDefault(server, 0);
    }

    public boolean limited(String server) {
        return budget(server) > 0;
    }

    public int used(String server) {
        int n = 0;
        for (Map.Entry<String, IntSupplier> e : usage.entrySet()) {
            if (server.equals(serverOf(e.getKey()))) n += Math.max(0, e.getValue().getAsInt());
        }
        return n;
    }

    /** 같은 서버의 다른 게임이 쓰는 양 (배틀로얄이 자기 무게를 따로 계산할 때) */
    public int usedByOthers(String game) {
        String server = serverOf(game);
        if (server == null) return 0;
        IntSupplier mine = usage.get(game);
        return used(server) - (mine == null ? 0 : Math.max(0, mine.getAsInt()));
    }

    /** 이 게임에 extra 만큼 더 써도 서버 예산 안인가 */
    public boolean fits(String game, int extra) {
        String server = serverOf(game);
        if (server == null || !limited(server)) return true;
        return used(server) + extra <= budget(server);
    }

    /** 새 방 하나 (측정 전 게임). 넘으면 503 SERVER_ROOMS_FULL */
    public void requireRoom(String game) {
        if (!fits(game, roomCost(game))) throw full();
    }

    /** 운영 화면: 서버별 사용량 / 한도 + 게임별 사용량 */
    public Map<String, Object> status() {
        Map<String, Object> out = new LinkedHashMap<>();
        for (String server : SERVERS) {
            Map<String, Integer> games = new LinkedHashMap<>();
            usage.forEach((game, used) -> {
                if (server.equals(serverOf(game))) games.put(game, Math.max(0, used.getAsInt()));
            });
            if (games.isEmpty()) continue; // 이 노드에 그 서버 게임이 없음 (역할 분리)
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("used", used(server));
            s.put("budget", budget(server));
            s.put("unit", "KB/s");
            s.put("games", games);
            out.put(server, s);
        }
        return out;
    }
}

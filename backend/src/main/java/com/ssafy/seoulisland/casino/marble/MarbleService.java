package com.ssafy.seoulisland.casino.marble;

import static com.ssafy.seoulisland.casino.marble.MarbleRules.BOARD;
import static com.ssafy.seoulisland.casino.marble.MarbleRules.require;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.casino.CasinoEscrow;
import com.ssafy.seoulisland.casino.CasinoWallet;
import com.ssafy.seoulisland.casino.marble.MarbleRules.Currency;
import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.ops.OffTickWriter;
import com.ssafy.seoulisland.ops.TickSchedulers;

/**
 * 동글마블 방 (메모리) — 홀덤({@code PokerService})과 같은 구조: 폴링 · 창 토큰 · 1초 tick · escrow 는 tick 밖에서 기록.
 *
 * <ul>
 *   <li>대기실: 방장이 정원 · 라운드 · 1인 베팅액을 정하고, 방장 외 전원이 준비하면 시작한다. 설정이 바뀌면 준비가 풀린다.</li>
 *   <li>시작: 선택한 재화의 전원 베팅액을 한 트랜잭션으로 예치한다. 한 명이라도 모자라면 전부 취소.</li>
 *   <li>라운드가 끝날 때마다 각자의 정산 가치를 확정({@link CasinoEscrow#confirmSet})하고, 경기가 끝나면 그 값으로 돌려준다.
 *       서버가 죽으면 기동 때 {@link CasinoEscrow#refundOpen} 이 마지막 확정 값으로 돌려준다 (합은 처음 예치와 같다).</li>
 *   <li>수수료 없음: 냥 · 카지노 칩 모두 escrow 가 받은 값 그대로 지급한다.</li>
 * </ul>
 */
@Service
public class MarbleService implements RoomDrain.Part {
    private static final long WINDOW_GRACE_MS = 5_000;
    private record WindowState(String token, long lastSeen, boolean closed) {}

    static final class Seat {
        final UUID id; final String name; final Map<String, Object> look;
        boolean ready; String escrow; int confirmed; boolean settling;
        Seat(UUID id, String name, Map<String, Object> look) { this.id = id; this.name = name; this.look = look; }
    }

    static final class Room {
        final UUID id = UUID.randomUUID(); final String name;
        final List<Seat> seats = new ArrayList<>();
        /** 경기에 돈을 건 자리 (경기 중 seats 와 같고, 끝난 뒤 나가도 정산이 끝날 때까지 남는다) */
        List<Seat> staked = List.of();
        UUID host; int capacity, rounds; long stake; int settingsVersion = 1;
        Currency currency = Currency.COIN;
        MarbleGame game; UUID session; long revision = 1, lastActivity; int confirmedRound; boolean confirming;
        Room(String name, int capacity, int rounds, long stake, long now) { this.name = name; this.capacity = capacity; this.rounds = rounds; this.stake = stake; this.lastActivity = now; }
        boolean playing() { return game != null && !"finished".equals(game.phase); }
        Seat member(UUID player) {
            return seats.stream().filter(s -> s.id.equals(player)).findFirst().orElseThrow(() -> new IllegalArgumentException("이 방의 참가자가 아니에요"));
        }
        void touch(long now) { revision++; lastActivity = now; }
    }

    final Map<UUID, Room> rooms = new LinkedHashMap<>();
    final Map<UUID, UUID> membership = new HashMap<>();
    final Map<UUID, Long> seen = new HashMap<>();
    private final Map<UUID, WindowState> windows = new HashMap<>();
    private final Island island;
    Random random = new SecureRandom();

    private CasinoEscrow escrow; private TransactionTemplate tx; private JdbcClient db; private RoomDrain drain;
    private OffTickWriter escrowWrites = OffTickWriter.inline();

    public MarbleService(Island island) { this.island = island; }

    /** 테스트에서 직접 만든 서비스는 원장 없이 메모리로만 돈다 */
    @Autowired(required = false)
    void ledger(CasinoEscrow escrow, PlatformTransactionManager txManager, JdbcClient db) {
        this.escrow = escrow; this.tx = new TransactionTemplate(txManager); this.db = db;
    }
    @Autowired(required = false)
    void offTickWrites(OffTickWriter writes) { this.escrowWrites = writes; }
    @Autowired(required = false)
    void drain(RoomDrain drain) { this.drain = drain; drain.register(this); }

    private void atCasino(PlayerPrincipal me) {
        if (!island.atPokerCasino(me.accountId())) throw new ApiProblem(403, "MARBLE_TOO_FAR", "강원 아일랜드 카지노 안에서 이용해 주세요");
    }
    private void refuseIfDraining() { if (drain != null) drain.refuseIfDraining(); }
    private Room room(UUID id) {
        Room r = rooms.get(id);
        if (r == null) throw new ApiProblem(404, "MARBLE_NOT_FOUND", "게임방이 종료됐어요");
        return r;
    }
    private boolean present(UUID player, long now) {
        WindowState state = windows.get(player);
        return !(state != null ? state.closed() || now - state.lastSeen() > WINDOW_GRACE_MS : now - seen.getOrDefault(player, 0L) > WINDOW_GRACE_MS);
    }
    /** 아바타 외형은 화면 표시용으로만 그대로 돌려준다. 너무 크면 버린다 */
    private static Map<String, Object> look(Map<String, Object> look) { return look == null || look.toString().length() > 2_000 ? null : look; }

    // ---------- 대기실 ----------

    public synchronized Map<String, Object> list(PlayerPrincipal me) {
        atCasino(me);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Room r : rooms.values()) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", r.id); row.put("name", r.name); row.put("count", r.seats.size()); row.put("capacity", r.capacity);
            row.put("rounds", r.rounds); row.put("stake", r.stake); row.put("currency", r.currency); row.put("playing", r.playing());
            items.add(row);
        }
        return Map.of("items", items, "config", MarbleRules.config());
    }

    public synchronized Map<String, Object> me(PlayerPrincipal me, String windowId) {
        UUID id = membership.get(me.playerId());
        return id == null ? null : state(me, id, windowId);
    }

    public synchronized Map<String, Object> create(PlayerPrincipal me, String name, int capacity, int rounds, long stake, Map<String, Object> look) {
        return create(me, name, capacity, rounds, stake, look, Currency.COIN);
    }

    public synchronized Map<String, Object> create(PlayerPrincipal me, String name, int capacity, int rounds, long stake, Map<String, Object> look, Currency currency) {
        atCasino(me);
        if (membership.containsKey(me.playerId())) return me(me, null);
        refuseIfDraining();
        MarbleRules.validate(capacity, rounds, stake);
        require(rooms.size() < 40, "게임방이 많아요. 잠시 뒤 다시 시도해 주세요");
        String title = name == null || name.isBlank() ? me.nickname() + "의 동글마블" : name.strip();
        require(title.length() <= 30, "방 이름은 30자까지 가능해요");
        long now = System.currentTimeMillis();
        Room r = new Room(title, capacity, rounds, stake, now);
        r.currency = currency == null ? Currency.COIN : currency;
        r.seats.add(new Seat(me.playerId(), me.nickname(), look(look)));
        r.host = me.playerId();
        rooms.put(r.id, r); membership.put(me.playerId(), r.id);
        return state(me, r.id, null);
    }

    public synchronized Map<String, Object> join(PlayerPrincipal me, UUID id, Map<String, Object> look) {
        atCasino(me);
        UUID current = membership.get(me.playerId());
        require(current == null || current.equals(id), "먼저 참여 중인 방에서 나와 주세요");
        Room r = room(id);
        if (current == null) {
            refuseIfDraining();
            require(!r.playing(), "이미 시작한 방이에요");
            require(r.seats.size() < r.capacity, "자리가 가득 찼어요");
            r.seats.add(new Seat(me.playerId(), me.nickname(), look(look)));
            membership.put(me.playerId(), id);
            r.touch(System.currentTimeMillis());
        }
        return state(me, id, null);
    }

    public synchronized void leave(PlayerPrincipal me, UUID id) {
        Room r = rooms.get(id);
        if (r == null || !id.equals(membership.get(me.playerId()))) return;
        require(!r.playing(), "경기가 끝난 뒤 나갈 수 있어요. 자리를 비우면 기본 선택으로 진행돼요");
        remove(r, me.playerId());
    }

    private void remove(Room r, UUID player) {
        membership.remove(player, r.id); seen.remove(player); windows.remove(player);
        r.seats.removeIf(s -> s.id.equals(player));
        if (player.equals(r.host)) r.host = r.seats.isEmpty() ? null : r.seats.get(0).id; // 방장 자동 승계: 먼저 들어온 사람
        r.touch(System.currentTimeMillis());
        if (r.seats.isEmpty()) close(r);
    }

    public synchronized void closeWindow(PlayerPrincipal me, UUID id, String windowId) {
        if (windowId == null || !id.equals(membership.get(me.playerId()))) return;
        WindowState current = windows.get(me.playerId());
        if (current != null && current.token().equals(windowId)) windows.put(me.playerId(), new WindowState(windowId, current.lastSeen(), true));
    }

    // ---------- 동작 ----------

    public record Action(String kind, Integer settingsVersion, Integer round, String choice, Boolean on, Integer capacity, Integer rounds, Long stake, Currency currency) {}

    public synchronized Map<String, Object> action(PlayerPrincipal me, UUID id, Action a) {
        Room r = room(id);
        Seat seat = r.member(me.playerId());
        long now = System.currentTimeMillis();
        advance(r, now);
        require(a != null && a.kind() != null, "알 수 없는 요청이에요");
        switch (a.kind()) {
            case "ready" -> {
                require(!r.playing(), "이미 시작했어요");
                require(a.settingsVersion() != null && a.settingsVersion() == r.settingsVersion, "방 설정이 바뀌었어요. 다시 확인해 주세요");
                seat.ready = Boolean.TRUE.equals(a.on());
            }
            case "settings" -> {
                require(me.playerId().equals(r.host), "방장만 설정을 바꿀 수 있어요");
                require(!r.playing(), "시작한 뒤에는 설정을 바꿀 수 없어요");
                require(a.capacity() != null && a.rounds() != null && a.stake() != null, "설정 값이 비었어요");
                MarbleRules.validate(a.capacity(), a.rounds(), a.stake());
                require(a.capacity() >= r.seats.size(), "지금 인원보다 정원을 줄일 수 없어요");
                r.capacity = a.capacity(); r.rounds = a.rounds(); r.stake = a.stake();
                if (a.currency() != null) r.currency = a.currency();
                r.settingsVersion++;
                for (Seat s : r.seats) s.ready = false;
            }
            case "start" -> start(r, me, a, now);
            case "choose" -> { require(r.playing() && a.round() != null, "지금은 선택할 수 없어요"); r.game.choose(me.playerId(), a.round(), a.choice()); }
            case "defend" -> { require(r.playing() && a.round() != null, "지금은 방어할 수 없어요"); r.game.defend(me.playerId(), a.round(), Boolean.TRUE.equals(a.on())); }
            default -> throw new IllegalArgumentException("알 수 없는 요청이에요");
        }
        r.touch(now);
        advance(r, now);
        return state(me, id, null);
    }

    private void start(Room r, PlayerPrincipal me, Action a, long now) {
        refuseIfDraining();
        require(me.playerId().equals(r.host), "방장만 시작할 수 있어요");
        require(!r.playing(), "이미 시작했어요");
        require(a.settingsVersion() != null && a.settingsVersion() == r.settingsVersion, "방 설정이 바뀌었어요. 다시 확인해 주세요");
        require(r.seats.size() >= MarbleRules.MIN_PLAYERS, "두 명 이상 모여야 시작할 수 있어요");
        require(r.seats.stream().allMatch(s -> s.ready || s.id.equals(r.host)), "모두 준비해야 시작할 수 있어요");
        require(r.staked.stream().noneMatch(s -> s.escrow != null), "지난 경기를 정산하고 있어요. 잠시 뒤 다시 시작해 주세요");
        MarbleRules.validate(r.capacity, r.rounds, r.stake);
        UUID session = UUID.randomUUID();
        if (escrow != null) {
            for (Seat s : r.seats) {
                long balance = balance(s.id, r.currency);
                require(balance >= r.stake, s.name + "님의 " + r.currency.unit + "이 부족해요 (베팅 " + String.format("%,d", r.stake) + r.currency.unit + ")");
            }
            // 전원 예치를 한 트랜잭션으로: 한 명이라도 실패하면 아무도 차감되지 않는다. 잠금 순서는 플레이어 id 순
            tx.executeWithoutResult(status -> r.seats.stream().map(s -> s.id).sorted().forEach(player -> {
                if (r.currency == Currency.LOUNGE_CHIP) escrow.openLounge("marble", r.id, player, session, (int) r.stake);
                else escrow.open("marble", r.id, player, session, (int) r.stake, r.stake);
            }));
        }
        for (Seat s : r.seats) {
            s.ready = false; s.confirmed = (int) r.stake;
            s.escrow = escrow == null ? null : CasinoEscrow.key(r.id, s.id, session);
        }
        r.staked = List.copyOf(r.seats);
        r.session = session;
        r.confirmedRound = 0;
        r.game = new MarbleGame(r.seats.stream().map(s -> s.id).toList(), r.seats.stream().map(s -> s.name).toList(), r.stake, r.rounds, now, random, r.currency);
    }

    /** 경기 진행 + 원장 맞추기 */
    private void advance(Room r, long now) {
        if (r.game == null) return;
        while (r.playing() && r.game.tick(now, random, player -> present(player, now))) r.touch(now);
        sync(r);
    }

    @Scheduled(fixedDelay = 1000, scheduler = TickSchedulers.GAME_TICKS)
    public synchronized void tick() {
        long now = System.currentTimeMillis();
        boolean draining = drain != null && drain.draining();
        for (Room r : List.copyOf(rooms.values())) {
            advance(r, now);
            if (r.playing()) continue; // 경기 중에는 자리 · 자산 유지: 자리를 비운 사람은 기본 선택으로 진행
            for (Seat s : List.copyOf(r.seats)) if (!present(s.id, now)) remove(r, s.id);
            if (rooms.containsKey(r.id) && (draining || now - r.lastActivity > 600_000)) close(r);
        }
    }

    // ---------- 예치 원장 ----------

    /** 라운드가 끝나면 정산 가치를 확정하고, 경기가 끝나면 그 값으로 돌려준다. 쓰기는 넣은 순서대로 (확정 → 정산) */
    private void sync(Room r) {
        MarbleGame g = r.game;
        if (escrow == null || g == null) return;
        boolean roundDone = "result".equals(g.phase) || "finished".equals(g.phase);
        if (roundDone && g.round > r.confirmedRound && !r.confirming) {
            int round = g.round; long[] values = g.values();
            Map<String, Integer> stacks = new LinkedHashMap<>();
            for (int i = 0; i < r.staked.size(); i++) if (r.staked.get(i).escrow != null) stacks.put(r.staked.get(i).escrow, (int) values[i]);
            r.confirming = true;
            escrowWrites.run(() -> {
                try {
                    escrow.confirmSet(stacks);
                    synchronized (this) {
                        r.confirmedRound = round;
                        for (Seat s : r.staked) if (s.escrow != null && stacks.containsKey(s.escrow)) s.confirmed = stacks.get(s.escrow);
                        r.confirming = false;
                    }
                } catch (RuntimeException failure) { synchronized (this) { r.confirming = false; } throw failure; }
            });
        }
        if ("finished".equals(g.phase)) for (int i = 0; i < r.staked.size(); i++) settleSeat(r.staked.get(i), (int) g.payouts[i]);
    }

    /** 실패하면 OPEN 으로 남아 다음 tick 에 다시 시도하고, 서버가 죽으면 refundOpen 이 마지막 확정 값으로 돌려준다 */
    private void settleSeat(Seat seat, int amount) {
        if (seat.escrow == null || seat.settling) return;
        String key = seat.escrow;
        seat.settling = true;
        escrowWrites.run(() -> {
            try {
                escrow.settle(key, amount);
                synchronized (this) { seat.escrow = null; seat.settling = false; }
            } catch (RuntimeException failure) { synchronized (this) { seat.settling = false; } throw failure; }
        });
    }

    /** 방 닫기. 경기 도중이면 진행 중인 라운드는 없던 일 — 모두 마지막 확정 값으로 (합이 맞음) */
    private void close(Room r) {
        rooms.remove(r.id);
        for (Seat s : r.seats) { membership.remove(s.id, r.id); seen.remove(s.id); windows.remove(s.id); }
        boolean finished = r.game != null && "finished".equals(r.game.phase);
        for (int i = 0; i < r.staked.size(); i++) settleSeat(r.staked.get(i), finished ? (int) r.game.payouts[i] : r.staked.get(i).confirmed);
    }

    // ---------- 화면 ----------

    private long balance(UUID player, Currency currency) {
        return currency == Currency.LOUNGE_CHIP ? new CasinoWallet(db).balance(player)
                : db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
    }

    public synchronized Map<String, Object> state(PlayerPrincipal me, UUID id, String windowId) {
        Room r = room(id);
        r.member(me.playerId());
        long now = System.currentTimeMillis();
        seen.put(me.playerId(), now);
        if (windowId != null && !windowId.isBlank()) {
            WindowState previous = windows.get(me.playerId());
            if (previous == null || !previous.token().equals(windowId) || !previous.closed()) windows.put(me.playerId(), new WindowState(windowId, now, false));
        }
        advance(r, now);
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", r.id); view.put("name", r.name); view.put("revision", r.revision); view.put("you", me.playerId());
        view.put("host", r.host); view.put("capacity", r.capacity); view.put("rounds", r.rounds); view.put("stake", r.stake);
        view.put("currency", r.currency);
        view.put("settingsVersion", r.settingsVersion); view.put("estimateSeconds", MarbleRules.estimateSeconds(r.rounds));
        view.put("phase", r.game == null ? "waiting" : r.playing() ? "playing" : "finished");
        view.put("config", MarbleRules.config()); view.put("now", now);
        if (db != null) {
            view.put("coinBalance", balance(me.playerId(), Currency.COIN));
            view.put("chipBalance", balance(me.playerId(), Currency.LOUNGE_CHIP));
        }
        List<Map<String, Object>> seats = new ArrayList<>();
        for (Seat s : r.seats) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", s.id); row.put("name", s.name); row.put("ready", s.ready); row.put("host", s.id.equals(r.host));
            row.put("present", present(s.id, now)); row.put("look", s.look);
            seats.add(row);
        }
        view.put("seats", seats);
        if (r.game != null) view.put("game", gameView(r, me.playerId(), now));
        return view;
    }

    private Map<String, Object> gameView(Room r, UUID viewer, long now) {
        MarbleGame g = r.game;
        Map<String, Object> out = new LinkedHashMap<>();
        boolean fever = g.fever();
        out.put("id", r.session); out.put("round", g.round); out.put("rounds", g.rounds); out.put("phase", g.phase); out.put("deadline", g.deadline);
        out.put("fever", fever); out.put("feverIn", Math.max(0, g.rounds - MarbleRules.feverRounds(g.rounds) + 1 - g.round));
        out.put("vault", g.vault); out.put("stake", g.stake); out.put("order", g.order());
        out.put("currency", g.currency);
        out.put("jackpotPercent", MarbleRules.JACKPOT_PERCENT); out.put("jackpotCap", MarbleRules.jackpotCap(g.stake)); out.put("vaultFee", MarbleRules.vaultFee(g.stake));
        List<Map<String, Object>> board = new ArrayList<>();
        for (int t = 0; t < MarbleRules.TILES; t++) {
            MarbleGame.Lot lot = g.lots[t];
            Map<String, Object> tile = new LinkedHashMap<>();
            tile.put("kind", BOARD.get(t).kind().name().toLowerCase()); tile.put("name", BOARD.get(t).name()); tile.put("group", BOARD.get(t).group());
            tile.put("price", MarbleRules.price(t, g.stake)); tile.put("baseToll", MarbleRules.toll(t, g.stake, 0, false, fever)); tile.put("owner", lot.owner); tile.put("level", lot.level); tile.put("deposit", lot.deposit);
            tile.put("toll", lot.owner < 0 ? 0 : MarbleRules.toll(t, g.stake, lot.level, g.monopoly(t), fever));
            tile.put("monopoly", g.monopoly(t)); tile.put("stealTried", lot.stealTried);
            board.add(tile);
        }
        out.put("board", board);
        long[] values = g.values();
        List<Map<String, Object>> players = new ArrayList<>();
        for (int i = 0; i < g.players.size(); i++) {
            MarbleGame.Player p = g.players.get(i);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", p.id); row.put("name", p.name); row.put("cash", p.cash); row.put("estate", g.estate(i)); row.put("total", g.assets(i));
            row.put("pos", p.pos); row.put("dice", p.dice); row.put("steals", p.steals); row.put("defense", p.defense); row.put("tollPass", p.tollPass);
            row.put("bankrupt", p.bankrupt); row.put("present", present(p.id, now)); row.put("chosen", p.choice != null);
            row.put("look", r.staked.get(i).look);
            if ("finished".equals(g.phase)) { row.put("payout", g.payouts[i]); row.put("net", g.payouts[i] - g.stake); }
            else row.put("settleValue", values[i]);
            players.add(row);
        }
        if ("finished".equals(g.phase)) { // 순위: 정산액 기준, 같으면 공동 순위
            for (Map<String, Object> row : players) {
                long mine = (long) row.get("payout");
                row.put("rank", 1 + players.stream().filter(o -> (long) o.get("payout") > mine).count());
            }
            out.put("highlights", g.highlights);
        }
        out.put("players", players); out.put("log", List.copyOf(g.log));
        List<Map<String, Object>> steals = new ArrayList<>();
        for (MarbleGame.Steal s : g.steals) steals.add(Map.of("attacker", s.attacker, "owner", s.owner, "tile", s.tile));
        out.put("steals", steals);
        int me = -1;
        for (int i = 0; i < g.players.size(); i++) if (g.players.get(i).id.equals(viewer)) me = i;
        out.put("me", me);
        if (me >= 0) {
            MarbleGame.Player p = g.players.get(me);
            out.put("offer", p.offer); out.put("choice", p.choice); out.put("needsChoice", "choice".equals(g.phase) && g.needsChoice(p) && p.choice == null);
            MarbleGame.Steal ask = "defense".equals(g.phase) ? g.defenseAsk(me) : null;
            if (ask != null) out.put("defenseAsk", Map.of("attacker", ask.attacker, "tile", ask.tile,
                    "percent", MarbleRules.STEAL_PERCENT, "defendedPercent", MarbleRules.DEFENDED_STEAL_PERCENT));
            out.put("stealPercent", MarbleRules.STEAL_PERCENT);
        }
        return out;
    }

    // ---------- drain ----------

    @Override public String game() { return "marble"; }
    @Override public synchronized int activeRooms() { return rooms.size(); }
    @Override public void endAll(String reason, RoomDrain.Rewarder rewarder) {
        synchronized (this) { for (Room r : List.copyOf(rooms.values())) close(r); }
        escrowWrites.flush(java.time.Duration.ofSeconds(30));
    }
}

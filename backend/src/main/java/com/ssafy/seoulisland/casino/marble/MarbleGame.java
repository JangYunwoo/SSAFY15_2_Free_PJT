package com.ssafy.seoulisland.casino.marble;

import static com.ssafy.seoulisland.casino.marble.MarbleRules.BOARD;
import static com.ssafy.seoulisland.casino.marble.MarbleRules.TILES;
import static com.ssafy.seoulisland.casino.marble.MarbleRules.require;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.function.Predicate;

import com.ssafy.seoulisland.casino.marble.MarbleRules.Kind;

/**
 * 동글마블 한 경기 (메모리 · 순수 상태 전이). 주사위 · 확률은 넘겨받은 난수로만 정하고, 돈은 이 안에서만 움직인다.
 *
 * <p>한 라운드: roll(주사위 + 이동) → choice(구매 · 건설 · 강탈 선택) → [defense(방어권)] → result → 다음 라운드.
 * 선택지와 금액은 "이동 직후 보드"(스냅샷)로 정해 {@link Offer} 에 적어 두고, 그 금액보다 더 걷지 않는다.
 * 같은 라운드의 처리 순서는 공개 우선순위({@link #order()})이며 라운드마다 한 자리씩 돈다.
 *
 * <p>불변식 ({@link #check()}): 현금 합 + 부동산 예치금 합 + 공동 금고 = 처음 예치 합.
 */
final class MarbleGame {

    static final class Player {
        final UUID id; final String name;
        long cash; int pos; int steals = MarbleRules.STEALS; int defense = MarbleRules.DEFENSES;
        boolean tollPass, bankrupt, debt;
        int[] dice = {};
        Offer offer; String choice;
        Player(UUID id, String name, long cash) { this.id = id; this.name = name; this.cash = cash; }
    }

    static final class Lot { int owner = -1; int level; long deposit; boolean stealTried; }

    /** 이번 라운드 도착 칸에서 할 수 있는 일 (스냅샷). kind: buy · build · toll · none */
    record Offer(int tile, String kind, int owner, long price, long toll, long stealCost, boolean canSteal, long stealValue,
            int level, boolean monopoly, boolean fever, boolean pass) {}

    static final class Steal {
        final int attacker, owner, tile; Boolean defend;
        Steal(int attacker, int owner, int tile) { this.attacker = attacker; this.owner = owner; this.tile = tile; }
    }

    final long stake; final int rounds;
    final MarbleRules.Currency currency;
    final List<Player> players = new ArrayList<>();
    final Lot[] lots = new Lot[TILES];
    final List<Steal> steals = new ArrayList<>();
    final Deque<Map<String, Object>> log = new ArrayDeque<>();
    final List<Map<String, Object>> highlights = new ArrayList<>();
    long vault; int round; String phase; long deadline; long[] payouts;
    private final int first; private long seq;

    MarbleGame(List<UUID> ids, List<String> names, long stake, int rounds, long now, Random rnd) {
        this(ids, names, stake, rounds, now, rnd, MarbleRules.Currency.COIN);
    }

    MarbleGame(List<UUID> ids, List<String> names, long stake, int rounds, long now, Random rnd, MarbleRules.Currency currency) {
        this.currency = currency;
        this.stake = stake; this.rounds = rounds;
        for (int i = 0; i < ids.size(); i++) players.add(new Player(ids.get(i), names.get(i), stake));
        for (int i = 0; i < TILES; i++) lots[i] = new Lot();
        first = rnd.nextInt(players.size());
        startRound(now, rnd);
    }

    // ---------- 조회 ----------

    /** 이번 라운드 처리 순서 (파산자 제외). 1라운드 시작 자리는 서버 추첨, 라운드마다 한 자리씩 뒤로 */
    List<Integer> order() {
        List<Integer> out = new ArrayList<>();
        for (int k = 0; k < players.size(); k++) {
            int i = (first + round - 1 + k) % players.size();
            if (!players.get(i).bankrupt) out.add(i);
        }
        return out;
    }
    long estate(int i) { long sum = 0; for (Lot l : lots) if (l.owner == i) sum += l.deposit; return sum; }
    long assets(int i) { return players.get(i).cash + estate(i); }
    boolean fever() { return MarbleRules.fever(round, rounds); }
    boolean monopoly(int tile) {
        int owner = lots[tile].owner;
        if (owner < 0) return false;
        for (int i = 0; i < TILES; i++) if (BOARD.get(i).group() == BOARD.get(tile).group() && lots[i].owner != owner) return false;
        return true;
    }
    int alive() { return (int) players.stream().filter(p -> !p.bankrupt).count(); }
    int index(UUID id) {
        for (int i = 0; i < players.size(); i++) if (players.get(i).id.equals(id)) return i;
        throw new IllegalArgumentException("이 경기의 참가자가 아니에요");
    }
    boolean needsChoice(Player p) {
        if (p.bankrupt || p.offer == null) return false;
        return switch (p.offer.kind()) {
            case "buy", "build" -> p.cash >= p.offer.price();
            case "toll" -> p.offer.canSteal();
            default -> false;
        };
    }
    Steal defenseAsk(int owner) {
        for (Steal s : steals) if (s.owner == owner && s.defend == null && players.get(owner).defense > 0) return s;
        return null;
    }

    /**
     * 지금 정산하면 각자 받는 냥: 현금 + 내 부동산 예치금 + 공동 금고 몫.
     * 금고는 생존자끼리 똑같이 나누고 나머지는 자리 순서로 1냥씩 (생존자가 없으면 전원). 합은 항상 처음 예치 합.
     */
    long[] values() {
        long[] out = new long[players.size()];
        List<Integer> share = new ArrayList<>();
        for (int i = 0; i < out.length; i++) { out[i] = assets(i); if (!players.get(i).bankrupt) share.add(i); }
        if (share.isEmpty()) for (int i = 0; i < out.length; i++) share.add(i);
        for (int k = 0; k < share.size(); k++) out[share.get(k)] += vault / share.size() + (k < vault % share.size() ? 1 : 0);
        return out;
    }

    void check() {
        long sum = vault;
        for (int i = 0; i < players.size(); i++) sum += assets(i);
        for (Lot l : lots) if (l.owner < 0 && l.deposit != 0) throw new IllegalStateException("marble: 주인 없는 예치금");
        if (sum != stake * players.size()) throw new IllegalStateException("marble: 냥 합계가 맞지 않아요 " + sum);
        for (Player p : players) if (p.cash < 0) throw new IllegalStateException("marble: 음수 잔액");
    }

    // ---------- 입력 ----------

    void choose(UUID id, int round, String kind) {
        require("choice".equals(phase) && round == this.round, "선택 시간이 지났어요");
        Player p = players.get(index(id));
        require(needsChoice(p), "지금은 선택할 것이 없어요");
        boolean ok = switch (p.offer.kind()) {
            case "buy" -> "buy".equals(kind) || "pass".equals(kind);
            case "build" -> "build".equals(kind) || "pass".equals(kind);
            default -> "steal".equals(kind) || "pay".equals(kind);
        };
        require(ok, "할 수 없는 선택이에요");
        require(p.choice == null || p.choice.equals(kind), "이미 선택했어요"); // 같은 요청을 다시 보내면 그대로 통과
        p.choice = kind;
    }

    void defend(UUID id, int round, boolean use) {
        require("defense".equals(phase) && round == this.round, "방어 시간이 지났어요");
        int owner = index(id);
        Steal s = defenseAsk(owner);
        if (s == null) { // 이미 답했으면 같은 답만 통과
            Steal answered = steals.stream().filter(x -> x.owner == owner && x.defend != null).findFirst().orElse(null);
            require(answered != null && answered.defend == use, "지금은 방어권을 쓸 수 없어요");
            return;
        }
        for (Steal x : steals) if (x.owner == owner && x.defend == null) x.defend = false; // 방어권은 라운드에 한 건만 (우선순위 앞 강탈)
        s.defend = use;
    }

    // ---------- 진행 ----------

    /** 마감이 지났거나 기다릴 사람이 없으면 다음 단계로. 바뀌었으면 true */
    boolean tick(long now, Random rnd, Predicate<UUID> present) {
        switch (phase) {
            case "roll" -> {
                if (now < deadline) return false;
                if (players.stream().anyMatch(this::needsChoice)) { phase = "choice"; deadline = now + MarbleRules.CHOICE_MS; }
                else resolve(now, rnd);
            }
            case "choice" -> {
                boolean waiting = players.stream().anyMatch(p -> needsChoice(p) && p.choice == null && present.test(p.id));
                if (now < deadline && waiting) return false;
                resolve(now, rnd);
            }
            case "defense" -> {
                boolean waiting = false;
                for (int i = 0; i < players.size(); i++) waiting |= defenseAsk(i) != null && present.test(players.get(i).id);
                if (now < deadline && waiting) return false;
                settle(now, rnd);
            }
            case "result" -> {
                if (now < deadline) return false;
                if (round >= rounds || alive() <= 1) finish(); else startRound(now, rnd);
            }
            default -> { return false; }
        }
        return true;
    }

    private void startRound(long now, Random rnd) {
        round++;
        steals.clear();
        for (int i : order()) {
            Player p = players.get(i);
            p.dice = new int[] { rnd.nextInt(6) + 1, rnd.nextInt(6) + 1, rnd.nextInt(6) + 1 };
            p.pos = (p.pos + p.dice[0] + p.dice[1] + p.dice[2]) % TILES;
            p.choice = null;
        }
        for (Player p : players) p.offer = null;
        for (int i : order()) players.get(i).offer = offer(i);
        if (round == rounds - MarbleRules.feverRounds(rounds) + 1) say("fever", "피버 시작! 통행료가 2배예요");
        phase = "roll"; deadline = now + MarbleRules.ROLL_MS;
    }

    private Offer offer(int i) {
        Player p = players.get(i);
        int t = p.pos; Lot lot = lots[t];
        if (BOARD.get(t).kind() != Kind.LAND) return new Offer(t, "none", -1, 0, 0, 0, false, 0, 0, false, fever(), false);
        if (lot.owner < 0) return new Offer(t, "buy", -1, MarbleRules.price(t, stake), 0, 0, false, 0, 0, false, fever(), false);
        if (lot.owner == i) {
            return lot.level < 2 ? new Offer(t, "build", i, MarbleRules.buildCost(t, stake, lot.level), 0, 0, false, 0, lot.level, monopoly(t), fever(), false)
                    : new Offer(t, "none", i, 0, 0, 0, false, 0, lot.level, monopoly(t), fever(), false);
        }
        long toll = p.tollPass ? 0 : MarbleRules.toll(t, stake, lot.level, monopoly(t), fever());
        long cost = toll + MarbleRules.stealFee(lot.deposit);
        boolean can = p.steals > 0 && !lot.stealTried && assets(i) >= cost;
        return new Offer(t, "toll", lot.owner, 0, toll, cost, can, lot.deposit, lot.level, monopoly(t), fever(), p.tollPass);
    }

    /** 1) 특수 칸 2) 구매 · 건설 3) 강탈 성립 — 모두 우선순위 순서. 방어권을 물어볼 사람이 있으면 defense 로 */
    private void resolve(long now, Random rnd) {
        List<Integer> order = order();
        for (int i : order) special(i, rnd, order);
        for (int i : order) {
            Player p = players.get(i); Offer o = p.offer; Lot lot = lots[o.tile()];
            String name = BOARD.get(o.tile()).name();
            if ("buy".equals(p.choice)) {
                if (lot.owner < 0 && p.cash >= o.price()) {
                    p.cash -= o.price(); lot.owner = i; lot.level = 0; lot.deposit = o.price();
                    say("buy", p.name + "님이 " + name + "을(를) " + won(o.price()) + "에 샀어요");
                } else say("miss", p.name + "님은 " + name + " 구매 순서가 밀렸어요 (차감 없음)");
            } else if ("build".equals(p.choice)) {
                if (lot.owner == i && lot.level == o.level() && p.cash >= o.price()) {
                    p.cash -= o.price(); lot.level++; lot.deposit += o.price();
                    say("build", p.name + "님이 " + name + "에 " + (lot.level == 1 ? "주택" : "빌딩") + "을 지었어요");
                } else say("miss", p.name + "님은 " + name + "에 건설하지 못했어요 (차감 없음)");
            }
        }
        for (int i : order) {
            Player p = players.get(i); Offer o = p.offer;
            if (!"toll".equals(o.kind()) || !"steal".equals(p.choice)) continue;
            if (lots[o.tile()].owner == o.owner() && steals.stream().noneMatch(s -> s.tile == o.tile())) steals.add(new Steal(i, o.owner(), o.tile()));
            else say("miss", p.name + "님의 강탈은 순서가 밀려 통행료로 처리돼요 (횟수 · 추가 비용 없음)");
        }
        boolean ask = false;
        for (int i = 0; i < players.size(); i++) ask |= defenseAsk(i) != null;
        if (ask) { phase = "defense"; deadline = now + MarbleRules.DEFENSE_MS; } else settle(now, rnd);
    }

    private void special(int i, Random rnd, List<Integer> order) {
        Player p = players.get(i);
        switch (BOARD.get(p.offer.tile()).kind()) {
            case VAULT -> say("vault", p.name + "님이 공동 금고에 " + won(pay(i, -1, MarbleRules.vaultFee(stake))) + "을 넣었어요");
            case JACKPOT -> {
                if (vault == 0) say("jackpot", "공동 금고가 비어 있어요");
                else if (rnd.nextInt(100) < MarbleRules.JACKPOT_PERCENT) {
                    long win = Math.min(vault, MarbleRules.jackpotCap(stake));
                    vault -= win; p.cash += win;
                    note("jackpot", p.name + "님 잭팟! 공동 금고에서 " + won(win));
                } else say("jackpot", p.name + "님은 잭팟을 놓쳤어요");
            }
            case EVENT -> {
                List<Integer> others = order.stream().filter(k -> k != i).toList();
                switch (rnd.nextInt(4)) {
                    case 0 -> { p.tollPass = true; say("event", p.name + "님이 통행료 1회 면제권을 받았어요"); }
                    case 1 -> {
                        if (others.isEmpty()) break;
                        Player q = players.get(others.get(rnd.nextInt(others.size())));
                        int pos = p.pos; p.pos = q.pos; q.pos = pos;
                        say("event", p.name + "님과 " + q.name + "님이 자리를 바꿨어요");
                    }
                    case 2 -> { int k = rnd.nextInt(3) + 1; p.pos = (p.pos + k) % TILES; say("event", p.name + "님이 " + k + "칸 더 갔어요"); }
                    default -> {
                        long got = 0;
                        for (int k : others) got += pay(k, i, MarbleRules.giftAmount(stake));
                        say("event", p.name + "님이 모두에게 용돈 " + won(got) + "을 받았어요");
                    }
                }
            }
            default -> { }
        }
    }

    /** 통행료와 성립한 강탈을 우선순위 순서로 처리하고 파산을 확정한다 */
    private void settle(long now, Random rnd) {
        for (int i : order()) {
            Player p = players.get(i); Offer o = p.offer;
            if (!"toll".equals(o.kind())) continue;
            Player owner = players.get(o.owner()); Lot lot = lots[o.tile()];
            String name = BOARD.get(o.tile()).name();
            if (o.pass()) p.tollPass = false;
            Steal s = steals.stream().filter(x -> x.attacker == i).findFirst().orElse(null);
            if (s != null && lot.owner == s.owner && assets(i) >= o.stealCost()) {
                pay(i, o.owner(), o.stealCost());
                p.steals--; lot.stealTried = true;
                boolean defended = Boolean.TRUE.equals(s.defend) && owner.defense > 0;
                if (defended) owner.defense--;
                boolean win = rnd.nextInt(100) < (defended ? MarbleRules.DEFENDED_STEAL_PERCENT : MarbleRules.STEAL_PERCENT);
                if (win && lot.owner == s.owner) lot.owner = i;
                note("steal", p.name + "님이 " + owner.name + "님의 " + name + " 강탈에 " + (win ? "성공" : "실패") + "했어요"
                        + (defended ? " (방어권 사용)" : "") + " · 비용 " + won(o.stealCost()));
            } else {
                if (s != null) say("miss", p.name + "님의 " + name + " 강탈은 무효예요 (횟수 · 추가 비용 없음)");
                if (o.pass()) say("toll", p.name + "님이 면제권으로 " + name + " 통행료를 넘겼어요");
                else {
                    long paid = pay(i, o.owner(), o.toll());
                    String text = p.name + "님이 " + owner.name + "님에게 통행료 " + won(paid);
                    if (paid >= stake / 10) note("toll", text); else say("toll", text);
                }
            }
        }
        for (Player p : players) {
            if (p.debt && assets(players.indexOf(p)) == 0) { p.bankrupt = true; note("bankrupt", p.name + "님이 파산했어요"); }
            p.debt = false;
        }
        check();
        phase = "result"; deadline = now + MarbleRules.RESULT_MS;
    }

    /**
     * from 이 to(-1 = 공동 금고)에게 amount 를 낸다. 현금이 모자라면 예치금이 작은 부동산부터(같으면 앞 칸부터) 청산하고,
     * 그래도 모자라면 가진 만큼만 낸다 (음수 · 추가 차감 없음). 실제로 낸 금액을 돌려준다.
     */
    private long pay(int from, int to, long amount) {
        Player p = players.get(from);
        while (p.cash < amount) {
            int pick = -1;
            for (int t = 0; t < TILES; t++) if (lots[t].owner == from && (pick < 0 || lots[t].deposit < lots[pick].deposit)) pick = t;
            if (pick < 0) break;
            Lot lot = lots[pick];
            p.cash += lot.deposit;
            say("liquidate", p.name + "님의 " + BOARD.get(pick).name() + "이(가) 청산됐어요 (+" + won(lot.deposit) + ")");
            lot.owner = -1; lot.level = 0; lot.deposit = 0;
        }
        long paid = Math.min(p.cash, amount);
        p.cash -= paid;
        if (to < 0) vault += paid; else players.get(to).cash += paid;
        if (paid < amount) p.debt = true;
        return paid;
    }

    private void finish() {
        check();
        payouts = values();
        phase = "finished";
    }

    private String won(long amount) { return String.format("%,d%s", amount, currency.unit); }
    private Map<String, Object> entry(String kind, String text) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("seq", ++seq); e.put("round", round); e.put("kind", kind); e.put("text", text);
        return e;
    }
    private void say(String kind, String text) { log.addLast(entry(kind, text)); while (log.size() > 40) log.removeFirst(); }
    /** 결과 화면에도 남기는 주요 기록 */
    private void note(String kind, String text) { say(kind, text); highlights.add(log.peekLast()); }
}

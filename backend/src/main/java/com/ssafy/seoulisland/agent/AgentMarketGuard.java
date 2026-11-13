package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * 유저 시장 독점 방지 (로드맵 8단계): 에이전트 계정은 유저 장터(디자인 · 차량)에 물건을 올리지 않는다. 읽기(GET)는 막지 않는다.
 *
 * <p>예외 하나 (2026-11-07 터미널 3): 사람이 만든 차를 사람이 등록한 매물에서 <b>사는 것</b>은 정책 안에서 허용한다.
 * 거래 자체(결제 · 소유권 이전 · 동시 구매 한 명만)는 기존 {@code VehicleMarketService} 원장이 원자적으로 처리하고,
 * 여기서는 시장 왜곡만 막는다.
 * <ul>
 *   <li>에이전트가 판 매물은 못 산다 (에이전트끼리 가격 띄우기 · 돌려막기 금지)</li>
 *   <li>등록 뒤 {@code app.agents.vehicle-market.human-first-minutes}(30분) 동안은 사람만 (사람 먼저)</li>
 *   <li>가격 상한 {@code max-price} 와 내 지갑의 절반을 넘는 비정상 고가는 안 산다</li>
 *   <li>에이전트 한 명은 하루 한 대, 한 판매자는 7일에 에이전트에게 3대까지 (특정 유저 몰아주기 방지)</li>
 * </ul>
 * 사람 계정은 그대로 지나간다.
 */
@Configuration
public class AgentMarketGuard implements HandlerInterceptor, WebMvcConfigurer {

    static final String[] PATHS = { "/api/v1/market/listings", "/api/v1/market/listings/*/purchase",
            "/api/v1/market/vehicle-listings", "/api/v1/market/vehicle-listings/*/purchase" };
    static final Pattern VEHICLE_PURCHASE = Pattern.compile("^/api/v1/market/vehicle-listings/([0-9a-fA-F-]{36})/purchase$");

    private final AgentAccounts accounts;
    private final JdbcClient db;
    private final long maxPrice;
    private final Duration humanFirst;
    private Clock clock = Clock.systemUTC();

    public AgentMarketGuard(AgentAccounts accounts, JdbcClient db,
            @Value("${app.agents.vehicle-market.max-price:20000}") long maxPrice,
            @Value("${app.agents.vehicle-market.human-first-minutes:30}") long humanFirstMinutes) {
        this.accounts = accounts;
        this.db = db;
        this.maxPrice = maxPrice;
        this.humanFirst = Duration.ofMinutes(Math.max(0, humanFirstMinutes));
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns(PATHS);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        if (!"POST".equalsIgnoreCase(request.getMethod())) return true;
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof PlayerPrincipal me) || !accounts.isAgent(me.playerId())) return true;
        Matcher m = VEHICLE_PURCHASE.matcher(request.getRequestURI());
        if (m.matches()) {
            String blocked = vehicleBuyBlock(me.playerId(), UUID.fromString(m.group(1)));
            if (blocked == null) return true;
            return deny(response, "AGENT_VEHICLE_POLICY", blocked);
        }
        // 작업지시 4번: 에이전트도 자기 차(만든 차 · 산 차)를 차량 거래소에 판다 — 열린 매물은 한 번에 하나까지 (가격은 거래소 규칙 그대로)
        if ("/api/v1/market/vehicle-listings".equals(request.getRequestURI())) {
            String blocked = vehicleListBlock(me.playerId());
            if (blocked == null) return true;
            return deny(response, "AGENT_VEHICLE_POLICY", blocked);
        }
        return deny(response, "AGENT_MARKET_FORBIDDEN", "에이전트는 유저 장터에서 사고팔지 않습니다.");
    }

    private static boolean deny(HttpServletResponse response, String code, String message) throws java.io.IOException {
        response.setStatus(HttpStatus.FORBIDDEN.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write("{\"code\":\"" + code + "\",\"message\":\"" + message.replace("\"", "'") + "\"}");
        return false;
    }

    /** 서버가 읽은 사실만: 판매자 · 가격 · 등록 시각 · 지갑 · 최근 구매 수 */
    record Facts(boolean sellerIsAgent, long price, Instant listedAt, long coins, long boughtToday, long sellerAgentSales) {
    }

    /** 막을 이유 (없으면 null). 순수 함수라 단위 테스트로 경계를 잰다 */
    static String decide(Facts f, Instant now, long maxPrice, Duration humanFirst) {
        if (f.sellerIsAgent()) return "에이전트가 올린 매물은 에이전트가 사지 않습니다.";
        if (f.listedAt() != null && f.listedAt().plus(humanFirst).isAfter(now)) return "새 매물은 사람이 먼저 볼 수 있게 잠시 뒤에 삽니다.";
        if (f.price() > maxPrice) return "가격이 에이전트 구매 상한을 넘습니다.";
        if (f.price() * 2 > f.coins()) return "지갑의 절반이 넘는 차는 사지 않습니다.";
        if (f.boughtToday() >= 1) return "에이전트는 하루에 차 한 대만 삽니다.";
        if (f.sellerAgentSales() >= 3) return "한 판매자에게서 너무 많이 샀습니다.";
        return null;
    }

    /** 에이전트 차 판매: 열린 매물이 이미 있으면 막는다 (한 번에 한 대) */
    String vehicleListBlock(UUID seller) {
        long open = db.sql("SELECT count(*) FROM vehicle_listings WHERE seller_player_id=? AND status='ACTIVE'").param(seller).query(Long.class).single();
        return open >= 1 ? "에이전트는 차를 한 번에 한 대만 내놓습니다." : null;
    }

    String vehicleBuyBlock(UUID buyer, UUID listing) {
        if (!db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)").param(buyer).query(Boolean.class).single())
            return "차량 구매 전에 운전면허를 취득해 주세요.";
        Instant now = clock.instant();
        var row = db.sql("SELECT seller_player_id, price, created_at FROM vehicle_listings WHERE id=? AND status='ACTIVE'").param(listing)
                .query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getLong(2), rs.getTimestamp(3).toInstant()}).optional();
        if (row.isEmpty()) return null; // 없는 · 팔린 매물은 거래 원장이 404 · 409 로 답한다
        UUID seller = (UUID) row.get()[0];
        long coins = db.sql("SELECT coin_balance FROM players WHERE id=?").param(buyer).query(Long.class).optional().orElse(0L);
        long today = db.sql("SELECT count(*) FROM vehicle_trades WHERE buyer_player_id=? AND created_at > ?")
                .params(buyer, Timestamp.from(now.minus(Duration.ofDays(1)))).query(Long.class).single();
        long sellerSales = db.sql("""
                SELECT count(*) FROM vehicle_trades t WHERE t.seller_player_id=? AND t.created_at > ?
                  AND t.buyer_player_id IN (SELECT p.id FROM players p JOIN auth_identities ai ON ai.account_id=p.account_id
                                            JOIN agent_cards c ON c.login_id=ai.provider_subject WHERE ai.provider='LOCAL')
                """).params(seller, Timestamp.from(now.minus(Duration.ofDays(7)))).query(Long.class).single();
        Facts facts = new Facts(accounts.isAgent(seller), (Long) row.get()[1], (Instant) row.get()[2], coins, today, sellerSales);
        return decide(facts, now, maxPrice, humanFirst);
    }
}

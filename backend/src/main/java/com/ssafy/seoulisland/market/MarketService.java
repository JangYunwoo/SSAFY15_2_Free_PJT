package com.ssafy.seoulisland.market;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.CoinTransaction;
import com.ssafy.seoulisland.economy.CoinTransactionRepository;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.market.MarketDtos.CreateListingRequest;
import com.ssafy.seoulisland.market.MarketDtos.EarningsResponse;
import com.ssafy.seoulisland.market.MarketDtos.ListingView;
import com.ssafy.seoulisland.market.MarketDtos.PurchaseResponse;
import com.ssafy.seoulisland.market.MarketDtos.Sale;

/**
 * 창작 장터: 작품 올리기 · 둘러보기 · 사기 · 판매 중지 · 판매 수익.
 *
 * <p>예전에는 프론트가 localStorage 에 가짜 장터를 들고 있었다. 이제 작품·구매·벨 이동이 모두
 * 서버에 남고, 벨 이동은 {@code coin_transactions} 원장에 한 줄씩 기록된다.
 *
 * <p><b>구매의 잠금 순서는 작품 → 지갑(플레이어 id 오름차순)</b>이다. 작품 행을 먼저 잠가
 * 판매 중지·같은 작품 동시 구매와 줄을 세우고, 구매자와 작가 지갑은 id 순서로 잠근다.
 * A 가 B 의 작품을, B 가 A 의 작품을 동시에 사도 두 요청이 같은 순서로 잠가서 교착하지 않는다.
 *
 * <p>수수료(가격의 10%)는 아무에게도 적립하지 않는다. 구매자에게서 빠진 벨 중 작가 몫만
 * 작가에게 가고 나머지는 사라진다(코인 소각). 시스템 진열품은 작가가 없어 전액이 사라진다.
 */
@Service
public class MarketService {

    static final long MIN_PRICE = 50;
    static final long MAX_PRICE = 3000;
    static final int MAX_NAME = 12;
    static final int MAX_ART = 700_000;
    static final int MAX_MODEL_URL = 512;
    static final String ART_PREFIX = "data:image/png;base64,";
    private static final Pattern HEX_COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private final MarketListingRepository listings;
    private final MarketPurchaseRepository purchases;
    private final GamePlayerRepository players;
    private final CoinTransactionRepository coinTransactions;

    public MarketService(MarketListingRepository listings, MarketPurchaseRepository purchases,
            GamePlayerRepository players, CoinTransactionRepository coinTransactions) {
        this.listings = listings;
        this.purchases = purchases;
        this.players = players;
        this.coinTransactions = coinTransactions;
    }

    /** 장터 수수료: 가격의 10% 반올림. */
    static long feeOf(long price) {
        return Math.round(price * 0.1);
    }

    // --- 둘러보기 ------------------------------------------------------------

    /**
     * 장터 목록. 로그인하지 않았으면 {@code me} 가 null 이고 판매 중인 작품만 보인다.
     * 로그인했으면 내가 올린 작품(심사 대기 포함)과 내가 산 작품도 함께 보인다.
     */
    @Transactional(readOnly = true)
    public List<ListingView> list(UUID me) {
        List<MarketListing> found = me == null
                ? listings.findOnSale(ReviewStatus.APPROVED)
                : listings.findVisibleTo(me, ReviewStatus.APPROVED);
        Set<UUID> owned = me == null ? Set.of() : new HashSet<>(purchases.findListingIdsByBuyer(me));
        Map<UUID, Long> sold = soldCounts(found);
        return found.stream()
                .map(listing -> view(listing, me, owned.contains(listing.getId()),
                        sold.getOrDefault(listing.getId(), 0L)))
                .toList();
    }

    private Map<UUID, Long> soldCounts(List<MarketListing> found) {
        Map<UUID, Long> sold = new HashMap<>();
        if (found.isEmpty()) {
            return sold;
        }
        List<UUID> ids = found.stream().map(MarketListing::getId).toList();
        for (Object[] row : purchases.countByListingIds(ids)) {
            sold.put((UUID) row[0], ((Number) row[1]).longValue());
        }
        return sold;
    }

    // --- 올리기 ----------------------------------------------------------------

    /** 새 작품은 심사 대기로 들어간다. 자동 심사({@link MarketReviewJob})가 통과시키기 전까지 남에게 안 보인다. */
    @Transactional
    public ListingView create(UUID me, CreateListingRequest request) {
        if (request == null) {
            throw invalid("요청 본문이 필요해요.");
        }
        MarketKind kind = MarketKind.fromApi(request.kind());
        if (kind == null) {
            throw invalid("종류는 top · furniture · car 중 하나예요.");
        }
        String name = request.name() == null ? "" : request.name().trim();
        int nameLength = name.codePointCount(0, name.length());
        if (nameLength < 1 || nameLength > MAX_NAME) {
            throw invalid("이름은 1~%d자로 지어 주세요.".formatted(MAX_NAME));
        }
        Long price = request.price();
        if (price == null || price < MIN_PRICE || price > MAX_PRICE || price % 10 != 0) {
            throw invalid("가격은 %d~%d 벨, 10 벨 단위로 정해 주세요.".formatted(MIN_PRICE, MAX_PRICE));
        }
        String art = request.art();
        if (art == null || !art.startsWith(ART_PREFIX) || art.length() <= ART_PREFIX.length()) {
            throw invalid("그림이 없어요.");
        }
        if (art.length() > MAX_ART) {
            throw invalid("그림이 너무 커요.");
        }
        String base = blankToNull(request.base());
        if (base != null && !HEX_COLOR.matcher(base).matches()) {
            throw invalid("바탕색은 #rrggbb 형식이어야 해요.");
        }
        String modelUrl = blankToNull(request.modelUrl());
        if (modelUrl != null && modelUrl.length() > MAX_MODEL_URL) {
            throw invalid("모델 주소가 너무 길어요.");
        }

        GamePlayer creator = players.findById(me).orElseThrow(ApiV1Exception::notFound);
        MarketListing listing = listings.saveAndFlush(new MarketListing(kind, name, price, art, base,
                modelUrl, creator.getId(), creator.getNickname()));
        return view(listing, me, false, 0);
    }

    // --- 사기 ------------------------------------------------------------------

    @Transactional
    public PurchaseResponse purchase(UUID me, UUID listingId) {
        // 1) 작품 잠금. 같은 작품의 판매 중지·동시 구매가 여기서 줄을 선다.
        MarketListing listing = listings.findByIdForUpdate(listingId).orElseThrow(ApiV1Exception::notFound);
        if (listing.isCreatedBy(me)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "내가 만든 작품이에요", "listingId", listingId);
        }
        if (!listing.isOnSale()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, "판매가 끝난 작품이에요",
                    "listingId", listingId);
        }
        if (purchases.existsByListingIdAndBuyerPlayerId(listingId, me)) {
            throw ApiV1Exception.detailed(ErrorCode.ALREADY_PURCHASED, "이미 산 작품이에요", "listingId", listingId);
        }

        long price = listing.getPrice();
        long fee = feeOf(price);
        long net = price - fee;

        // 2) 지갑 잠금. 교착을 피하려고 언제나 id 오름차순으로 잠근다.
        UUID creatorId = listing.getCreatorPlayerId();
        Map<UUID, GamePlayer> wallets = lockInOrder(me, creatorId);
        GamePlayer buyer = wallets.get(me);
        if (buyer == null) {
            throw ApiV1Exception.notFound();
        }

        // 0 벨 거래는 원장이 받지 않는다 (ck_coin_transaction_amount). 최소 가격이 50 이라 보통은 없다.
        if (price > 0) {
            if (!buyer.debit(price)) {
                throw ApiV1Exception.detailed(ErrorCode.INSUFFICIENT_COIN, "벨이 모자라요",
                        "price", price, "coinBalance", buyer.getCoinBalance());
            }
            coinTransactions.save(new CoinTransaction(buyer, -price, buyer.getCoinBalance(),
                    CoinReasonType.MARKET_BUY, listingId, null, CoinLegType.BUYER_DEBIT));
        }

        GamePlayer creator = creatorId == null ? null : wallets.get(creatorId);
        if (creator != null && net > 0) {
            creator.credit(net);
            coinTransactions.save(new CoinTransaction(creator, net, creator.getCoinBalance(),
                    CoinReasonType.CREATOR_ROYALTY, listingId, null, CoinLegType.CREATOR_CREDIT));
        }

        try {
            purchases.saveAndFlush(new MarketPurchase(listingId, me, price, fee, net));
        } catch (DataIntegrityViolationException e) {
            // 작품 행 잠금으로 보통은 위 검사에서 걸러진다. 그래도 DB 유일 조건이 최종 방어선이다.
            String message = String.valueOf(e.getMostSpecificCause().getMessage());
            if (message.contains("uq_market_purchase_listing_buyer")) {
                throw ApiV1Exception.of(ErrorCode.ALREADY_PURCHASED, "이미 산 작품이에요");
            }
            throw e;
        }

        ListingView view = view(listing, me, true, purchases.countByListingId(listingId));
        return new PurchaseResponse(view, buyer.getCoinBalance(), fee, net);
    }

    private Map<UUID, GamePlayer> lockInOrder(UUID buyerId, UUID creatorId) {
        List<UUID> ids = new ArrayList<>();
        ids.add(buyerId);
        if (creatorId != null && !creatorId.equals(buyerId)) {
            ids.add(creatorId);
        }
        ids.sort(null);
        Map<UUID, GamePlayer> locked = new HashMap<>();
        for (UUID id : ids) {
            players.findByIdForUpdate(id).ifPresent(player -> locked.put(id, player));
        }
        return locked;
    }

    // --- 판매 중지 ---------------------------------------------------------------

    /** 작가만 멈출 수 있다. 남의 작품은 존재 사실도 숨긴다(404). 이미 산 사람의 소유는 그대로다. */
    @Transactional
    public ListingView stop(UUID me, UUID listingId) {
        MarketListing listing = listings.findByIdForUpdate(listingId)
                .filter(found -> found.isCreatedBy(me))
                .orElseThrow(ApiV1Exception::notFound);
        listing.stop();
        listings.flush();
        return view(listing, me, purchases.existsByListingIdAndBuyerPlayerId(listingId, me),
                purchases.countByListingId(listingId));
    }

    // --- 판매 수익 ---------------------------------------------------------------

    @Transactional(readOnly = true)
    public EarningsResponse earnings(UUID me) {
        List<Sale> sales = new ArrayList<>();
        long gross = 0;
        long commission = 0;
        long net = 0;
        for (Object[] row : purchases.findSalesOf(me)) {
            MarketPurchase purchase = (MarketPurchase) row[0];
            String name = (String) row[1];
            MarketKind kind = (MarketKind) row[2];
            String buyerName = (String) row[3];
            sales.add(new Sale(purchase.getId(), purchase.getListingId(), name, kind.api(), buyerName,
                    purchase.getPrice(), purchase.getFee(), purchase.getNet(),
                    purchase.getCreatedAt().toEpochMilli()));
            gross += purchase.getPrice();
            commission += purchase.getFee();
            net += purchase.getNet();
        }
        return new EarningsResponse(sales, sales.size(), gross, commission, net);
    }

    // --- 공통 ------------------------------------------------------------------

    private static ListingView view(MarketListing listing, UUID me, boolean owned, long soldCount) {
        return new ListingView(
                listing.getId(),
                listing.getKind().api(),
                listing.getName(),
                listing.getPrice(),
                listing.getArt(),
                listing.getSeedKey(),
                listing.getBaseColor(),
                listing.getModelUrl(),
                listing.getCreatorPlayerId(),
                listing.getCreatorName(),
                me != null && listing.isCreatedBy(me),
                me != null && owned,
                listing.isActive(),
                listing.getReviewStatus().api(),
                listing.getReviewNote(),
                soldCount,
                listing.getCreatedAt().toEpochMilli());
    }

    private static String blankToNull(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }

    private static ApiV1Exception invalid(String message) {
        return ApiV1Exception.of(ErrorCode.INVALID_REQUEST, message);
    }
}

package com.ssafy.seoulisland.market;

import java.util.List;
import java.util.UUID;

/**
 * 창작 장터 API 요청·응답.
 *
 * <p>필드 이름은 프론트가 localStorage 시절에 쓰던 모양을 그대로 따른다
 * ({@code base}, {@code at}(epoch 밀리초), 소문자 {@code kind}·{@code review}).
 * 화면 코드를 덜 고치게 하려는 것이다.
 */
public final class MarketDtos {

    private MarketDtos() {
    }

    /**
     * 작품 하나.
     *
     * @param art       사용자가 그린 PNG data URL. 진열품이면 null
     * @param seedKey   클라이언트 내장 그림 이름. 사용자 작품이면 null
     * @param base      바탕색 {@code #rrggbb}
     * @param mine      내가 올린 작품인지 (로그인 안 했으면 false)
     * @param owned     내가 산 작품인지 (로그인 안 했으면 false)
     * @param review    {@code pending}·{@code approved}·{@code rejected}
     * @param soldCount 팔린 수
     * @param at        올린 시각 (epoch 밀리초)
     */
    public record ListingView(
            UUID id,
            String kind,
            String name,
            long price,
            String art,
            String seedKey,
            String base,
            String modelUrl,
            UUID creatorPlayerId,
            String creatorName,
            boolean mine,
            boolean owned,
            boolean active,
            String review,
            String reviewNote,
            long soldCount,
            long at) {
    }

    public record ListingListResponse(List<ListingView> listings) {
    }

    /**
     * 작품 올리기. 검사는 {@link MarketService} 가 한다 (메시지를 화면 문구에 맞추려고).
     * 가격은 정수만 받는다.
     */
    public record CreateListingRequest(
            String kind,
            String name,
            Long price,
            String art,
            String base,
            String modelUrl) {
    }

    /**
     * 구매 결과.
     *
     * @param coinBalance 구매자의 남은 벨
     * @param fee         장터 수수료 (가격의 10%, 반올림)
     * @param net         작가가 받은 몫
     */
    public record PurchaseResponse(ListingView listing, long coinBalance, long fee, long net) {
    }

    /** 내 작품이 팔린 한 건. {@code at} 은 epoch 밀리초. */
    public record Sale(
            UUID id,
            UUID listingId,
            String name,
            String kind,
            String buyerName,
            long price,
            long fee,
            long net,
            long at) {
    }

    /**
     * 판매 수익 요약.
     *
     * @param gross      판매 금액 합계
     * @param commission 수수료 합계
     * @param net        실제로 받은 벨 합계
     */
    public record EarningsResponse(List<Sale> sales, long count, long gross, long commission, long net) {
    }
}

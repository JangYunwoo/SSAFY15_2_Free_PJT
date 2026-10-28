package com.ssafy.seoulisland.loan;

import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

/**
 * 동글스울 은행 대출 (회원만).
 *
 * <pre>
 * GET  /api/v1/loans                      내 대출 · 담보로 쓸 수 있는 집과 한도 · 규칙
 * POST /api/v1/loans/mortgage             { parcelId, loanAmount } → 대출 받아 집 사기 (201)
 * POST /api/v1/loans/mortgage-home        { roof, wall, loanAmount } → 대출 받아 배치형 단독주택 사기 (201 · 응답은 /home-sites/purchase + loan)
 * POST /api/v1/loans/cash                 { propertyId, amount } → 집 담보 현금 대출 (201)
 * POST /api/v1/loans/{loanId}/repayments  { amount } → 갚기 (201)
 * </pre>
 *
 * 쓰기는 모두 Idempotency-Key 가 필요하다. 이자·기한·한도는 서버가 정한다. 본문에 다른 필드가 오면 400 이다.
 */
@RestController
@RequestMapping("/api/v1")
public class LoanController {
    private final LoanService loans;
    public LoanController(LoanService loans) { this.loans = loans; }
    private UUID account(Authentication auth) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal) auth.getPrincipal()).accountId(); }

    record Mortgage(@NotNull UUID parcelId, @NotNull Long loanAmount) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record MortgageHome(String roof, String wall, @NotNull Long loanAmount) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Cash(@NotNull UUID propertyId, @NotNull Long amount) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Repay(@NotNull Long amount) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    @GetMapping("/loans") Object status(Authentication auth) { return loans.status(account(auth)); }

    @PostMapping("/loans/mortgage")
    ResponseEntity<?> mortgage(Authentication auth, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Mortgage body) {
        var r = loans.mortgage(account(auth), body.parcelId(), body.loanAmount(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @PostMapping("/loans/mortgage-home")
    ResponseEntity<?> mortgageHome(Authentication auth, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody MortgageHome body) {
        var r = loans.mortgageHome(account(auth), body.roof(), body.wall(), body.loanAmount(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @PostMapping("/loans/cash")
    ResponseEntity<?> cash(Authentication auth, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Cash body) {
        var r = loans.cash(account(auth), body.propertyId(), body.amount(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @PostMapping("/loans/{loanId}/repayments")
    ResponseEntity<?> repay(Authentication auth, @PathVariable UUID loanId, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Repay body) {
        var r = loans.repay(account(auth), loanId, body.amount(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }
}

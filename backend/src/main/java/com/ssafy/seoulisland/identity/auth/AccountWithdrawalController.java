package com.ssafy.seoulisland.identity.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me/account")
class AccountWithdrawalController {
    private final AccountWithdrawalService withdrawals;
    AccountWithdrawalController(AccountWithdrawalService withdrawals) { this.withdrawals=withdrawals; }
    record Request(@NotBlank String confirmation,@Size(max=64) String currentPassword) {
        @Override public String toString() { return "WithdrawalRequest[redacted]"; }
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void withdraw(@CurrentPlayer PlayerPrincipal me,@Valid @RequestBody Request body,
                  HttpServletRequest request,HttpServletResponse response) {
        withdrawals.withdraw(me,body.confirmation(),body.currentPassword());
        new SecurityContextLogoutHandler().logout(request,response,SecurityContextHolder.getContext().getAuthentication());
    }
}

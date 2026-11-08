package com.ssafy.seoulisland.attendance;

import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 📅 7일 연속 출석 보상 (회원만).
 *
 * <pre>
 * GET  /api/v1/me/attendance        → { today, day, claimedToday, stamped, days: [{ day, coins, items: [{ id, name }](성별 머리 포함), title, big }] }
 * POST /api/v1/me/attendance/claim  → 위와 같고 + claimed { day, coins, items, title, swapped } (오늘 이미 받았으면 null) + coinBalance
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/me/attendance")
public class AttendanceController {
    private final AttendanceService attendance;
    public AttendanceController(AttendanceService attendance) { this.attendance = attendance; }
    private UUID me(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).playerId(); }

    @GetMapping Object view(Authentication auth) { return attendance.view(me(auth)); }
    @PostMapping("/claim") Object claim(Authentication auth) { return attendance.claim(me(auth)); }
}

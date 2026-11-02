package com.ssafy.seoulisland.identity;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * 게임 안의 플레이어(캐릭터). 계정 1개당 1명이다.
 *
 * <p>테이블 {@code players} (V1__foundation.sql). 옛 손님 데모용 테이블 {@code player} 와는 다르다
 * (그 엔티티와 API 는 지웠고 테이블만 남아 있다).
 *
 * <p>{@code coinBalance} 는 빠른 조회용 현재값이고, 모든 변경 근거는
 * {@code coin_transactions} 원장에 남는다.
 */
@Entity
@Table(name = "players")
public class GamePlayer {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "account_id", nullable = false, unique = true)
    private Account account;

    @Column(name = "nickname", nullable = false, length = 20, unique = true)
    private String nickname;

    @Column(name = "coin_balance", nullable = false)
    private long coinBalance;

    /** 누적 플레이 시간 (초). 섬 서버가 1분마다 SQL 로 더한다 (admin/session/SessionRecorder) — 엔티티는 읽기만 */
    @Column(name = "play_seconds", nullable = false, insertable = false, updatable = false)
    private long playSeconds;

    /** 마지막 위치 {@code {"worldCode":...,"x":...,"y":...,"z":...}} JSON. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "last_position", columnDefinition = "jsonb")
    private String lastPosition;

    @Version
    @Column(name = "row_version", nullable = false)
    private long rowVersion;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected GamePlayer() {
    }

    public GamePlayer(Account account, String nickname) {
        this.account = account;
        this.nickname = nickname;
        this.coinBalance = 0L;
        Instant now = Instant.now();
        this.createdAt = now;
        this.updatedAt = now;
    }

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) {
            createdAt = now;
        }
        updatedAt = now;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    /** 코인을 지급한다. 금액은 1 이상이어야 한다. */
    public void credit(long amount) {
        requirePositive(amount);
        coinBalance = Math.addExact(coinBalance, amount);
    }

    /**
     * 코인을 차감한다.
     *
     * @return 잔액이 모자라면 {@code false} (이때 잔액은 그대로 둔다)
     */
    public boolean debit(long amount) {
        requirePositive(amount);
        if (amount > coinBalance) {
            return false;
        }
        coinBalance -= amount;
        return true;
    }

    private static void requirePositive(long amount) {
        if (amount <= 0) {
            throw new IllegalArgumentException("코인 금액은 1 이상이어야 합니다: " + amount);
        }
    }

    public void updateLastPosition(String lastPosition) {
        this.lastPosition = lastPosition;
    }

    public void rename(String nickname) {
        this.nickname = nickname;
    }

    public UUID getId() {
        return id;
    }

    public Account getAccount() {
        return account;
    }

    public String getNickname() {
        return nickname;
    }

    public long getCoinBalance() {
        return coinBalance;
    }

    public long getPlaySeconds() {
        return playSeconds;
    }

    public String getLastPosition() {
        return lastPosition;
    }

    public long getRowVersion() {
        return rowVersion;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}

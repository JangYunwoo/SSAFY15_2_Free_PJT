package com.ssafy.seoulisland.record;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

import com.ssafy.seoulisland.player.Player;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

/** 주민 × 미니게임 최고 기록 (랭킹에 쓰임) */
@Entity
@Table(name = "game_record",
        uniqueConstraints = @UniqueConstraint(columnNames = {"player_id", "game_id"}),
        indexes = @Index(name = "idx_record_game_best", columnList = "game_id, best_score"))
public class GameRecord {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "player_id")
    private Player player;

    @Column(name = "game_id", nullable = false, length = 20)
    private String gameId;

    @Column(name = "best_score", nullable = false)
    private int bestScore;

    @Column(nullable = false)
    private int playCount;

    /** 최고 기록을 세운 때 (같은 점수면 먼저 세운 주민이 위) */
    @Column(nullable = false)
    private LocalDateTime bestAt;

    protected GameRecord() {
    }

    public GameRecord(Player player, String gameId) {
        this.player = player;
        this.gameId = gameId;
        this.bestAt = now();
    }

    /** 이번 점수를 반영하고, 최고 기록을 새로 세웠으면 true */
    public boolean play(int score) {
        playCount++;
        if (score > bestScore) {
            bestScore = score;
            bestAt = now();
            return true;
        }
        return false;
    }

    /** DB 컬럼(timestamp(6))과 같은 마이크로초 단위 — 반올림된 저장값과 비교해 내가 내 앞에 세어지는 일 방지 */
    private static LocalDateTime now() {
        return LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    public Long getId() { return id; }
    public Player getPlayer() { return player; }
    public String getGameId() { return gameId; }
    public int getBestScore() { return bestScore; }
    public int getPlayCount() { return playCount; }
    public LocalDateTime getBestAt() { return bestAt; }
}

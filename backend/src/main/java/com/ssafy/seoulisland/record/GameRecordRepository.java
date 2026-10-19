package com.ssafy.seoulisland.record;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface GameRecordRepository extends JpaRepository<GameRecord, Long> {

    Optional<GameRecord> findByPlayerIdAndGameId(Long playerId, String gameId);

    List<GameRecord> findByPlayerId(Long playerId);

    @Query("select r from GameRecord r join fetch r.player "
            + "where r.gameId = :gameId and r.bestScore > 0 "
            + "order by r.bestScore desc, r.bestAt asc")
    List<GameRecord> findRanking(@Param("gameId") String gameId, Pageable pageable);

    /** 나보다 위에 있는 주민 수 (점수가 높거나, 같은 점수를 먼저 세운 주민) */
    // DB의 timestamp 정밀도가 Java보다 낮아도 자기 자신을 앞선 기록으로 세지 않는다.
    @Query("select count(r) from GameRecord r where r.gameId = :gameId and r.id <> :recordId and "
            + "(r.bestScore > :score or (r.bestScore = :score and r.bestAt < :bestAt))")
    long countAhead(@Param("recordId") Long recordId, @Param("gameId") String gameId,
                   @Param("score") int score, @Param("bestAt") LocalDateTime bestAt);
}

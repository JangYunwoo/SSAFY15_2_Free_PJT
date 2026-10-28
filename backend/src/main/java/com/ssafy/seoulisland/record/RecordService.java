package com.ssafy.seoulisland.record;

import java.util.ArrayList;
import java.util.List;

import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.player.Player;
import com.ssafy.seoulisland.player.PlayerService;
import com.ssafy.seoulisland.record.RecordDtos.RankingEntry;
import com.ssafy.seoulisland.record.RecordDtos.SubmitResponse;

@Service
@Transactional(readOnly = true)
public class RecordService {

    private final GameRecordRepository records;
    private final PlayerService players;

    public RecordService(GameRecordRepository records, PlayerService players) {
        this.records = records;
        this.players = players;
    }

    /** 미니게임 한 판 결과: 최고 기록 갱신 + 냥 지급 + 내 순위. 냥은 서버 공식(점수 → 코인)으로, 화면이 보낸 coins 는 쓰지 않는다 (S9). */
    @Transactional
    public SubmitResponse submit(Long playerId, String gameId, int score, int coins) {
        GameCatalog.Game game = GameCatalog.get(gameId);
        Player player = players.find(playerId);
        GameRecord record = records.findByPlayerIdAndGameId(playerId, gameId)
                .orElseGet(() -> records.save(new GameRecord(player, gameId)));
        boolean newBest = record.play(score);
        player.earn(GameCatalog.coinsFor(game.id(), score));
        records.flush();
        Long rank = record.getBestScore() > 0
                ? records.countAhead(record.getId(), gameId, record.getBestScore(), record.getBestAt()) + 1
                : null;
        return new SubmitResponse(record.getBestScore(), newBest, rank, players.toResponse(player));
    }

    public List<RankingEntry> ranking(String gameId, int size) {
        GameCatalog.get(gameId);
        int limit = Math.max(1, Math.min(size, 50));
        List<RankingEntry> out = new ArrayList<>();
        long rank = 0;
        for (GameRecord r : records.findRanking(gameId, PageRequest.of(0, limit))) {
            out.add(new RankingEntry(++rank, r.getPlayer().getNickname(), r.getBestScore()));
        }
        return out;
    }
}

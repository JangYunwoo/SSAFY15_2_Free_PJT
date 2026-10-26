package com.ssafy.seoulisland.npc;

import java.util.Map;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 내 화면에서만 주민 꾸미기 (설계 npc-life-companion 14-3). 로그인 필요 · 내 것만 오간다 (섬에 알리지 않음).
 * <ul>
 *   <li>{@code GET /api/v1/npcs/looks} → {@code 200 { looks: [{ code, vehicleId, vehicleRevision, nickname }] }}: 꾸민 주민만</li>
 *   <li>{@code GET /api/v1/npcs/looks/vehicles} → {@code 200 { items: [{ id, name, revision, thumbUrl, colors }] }}: 주민 몸으로 고를 수 있는 내 앞모습 캐릭터 탈것</li>
 *   <li>{@code PUT /api/v1/npcs/{code}/look { vehicleId?, nickname? }} → {@code 200 { look, reaction }}: reaction 은 처음 별명을 붙일 때 주민 한마디 { speech, emotion } (아니면 null).
 *       남의 · 없는 탈것 {@code 404 DRAWN_VEHICLE_NOT_FOUND} · 캐릭터가 아닌 탈것 {@code 400 NPC_LOOK_NOT_CHARACTER} · 별명 {@code 400 INVALID_NPC_NICKNAME} · 모르는 주민 {@code 404 NPC_NOT_FOUND}</li>
 *   <li>{@code DELETE /api/v1/npcs/{code}/look} → {@code 204}: [원래대로]</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/npcs")
public class NpcLookController {

    private final NpcLooks looks;

    NpcLookController(NpcLooks looks) {
        this.looks = looks;
    }

    @GetMapping("/looks")
    public ResponseEntity<Map<String, Object>> mine(@CurrentPlayer PlayerPrincipal me) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("looks", looks.mine(me.playerId())));
    }

    @GetMapping("/looks/vehicles")
    public ResponseEntity<Map<String, Object>> vehicles(@CurrentPlayer PlayerPrincipal me) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("items", looks.vehicles(me.playerId())));
    }

    @PutMapping("/{code}/look")
    public ResponseEntity<NpcLooks.SaveReply> save(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody(required = false) NpcLooks.LookRequest req) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(looks.save(me.playerId(), code, req));
    }

    @DeleteMapping("/{code}/look")
    public ResponseEntity<Void> reset(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        looks.reset(me.playerId(), code);
        return ResponseEntity.noContent().build();
    }
}

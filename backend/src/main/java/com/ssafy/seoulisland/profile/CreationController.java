package com.ssafy.seoulisland.profile;

import java.util.Map;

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

import tools.jackson.databind.JsonNode;

/**
 * 내가 만든 것 보관함. 예전에는 브라우저 localStorage 에만 있던 값이다.
 *
 * <pre>
 * GET    /api/v1/me/creations/{kind}         -> 200 { items: [{ slot, name, data, updatedAt }], limit }  최근 고친 순
 * PUT    /api/v1/me/creations/{kind}/{slot}  { name, data } -> 200 { slot, name, data, updatedAt }  칸 통째로 교체
 * DELETE /api/v1/me/creations/{kind}/{slot}  -> 204
 * </pre>
 * kind: drawing · blaster · kart-circuit
 */
@RestController
@RequestMapping("/api/v1/me/creations/{kind}")
public class CreationController {

    private final CreationService creations;

    public CreationController(CreationService creations) {
        this.creations = creations;
    }

    @GetMapping
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me, @PathVariable String kind) {
        return creations.list(me.playerId(), kind);
    }

    @PutMapping("/{slot}")
    public Map<String, Object> put(@CurrentPlayer PlayerPrincipal me, @PathVariable String kind, @PathVariable String slot,
            @RequestBody JsonNode body) {
        return creations.put(me.playerId(), kind, slot, body);
    }

    @DeleteMapping("/{slot}")
    public ResponseEntity<Void> delete(@CurrentPlayer PlayerPrincipal me, @PathVariable String kind, @PathVariable String slot) {
        creations.delete(me.playerId(), kind, slot);
        return ResponseEntity.noContent().build();
    }
}

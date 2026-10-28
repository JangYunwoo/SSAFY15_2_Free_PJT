package com.ssafy.seoulisland.mvp;
import java.util.Map;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.core.Authentication;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1")
public class CustomizationController {
    private final CustomizationService service;
    private final CustomizationCatalog catalog;
    public CustomizationController(CustomizationService service,CustomizationCatalog catalog) { this.service=service;this.catalog=catalog; }
    private UUID account(Authentication a) { return ((PlayerPrincipal)a.getPrincipal()).accountId(); }
    record Purchase(@NotBlank String itemId,@Min(1) @Max(20) int count) {}
    record Equip(@NotBlank String slot,@NotBlank String itemId) {}
    record DrawnHair(@NotNull UUID creationId,@Min(0) long expectedRevision) {}
    record DrawnTop(@NotNull UUID creationId,@Min(0) long expectedRevision) {}
    record House(@NotNull JsonNode items,@Min(0) long revision) {}
    @GetMapping("/customization/items") Object items() { return catalog.all(); }
    @GetMapping("/me/customization") Object state(Authentication a) { return service.state(account(a)); }
    @PutMapping("/me/customization/profile") Object profile(Authentication a,@RequestBody Map<String,Object> look) { return service.initialize(account(a),look); }
    @PostMapping("/me/customization/purchases") Object buy(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Purchase r) { return service.purchase(account(a),r.itemId(),r.count(),key); }
    record Checkout(@NotNull Map<String,String> outfit) {}
    /** 👗 피팅룸: 입어 본 착장의 없는 아이템을 모두 사고 그대로 장착 (한 번에) */
    @PostMapping("/me/customization/checkout") Object checkout(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Checkout r) { return service.checkout(account(a),r.outfit(),key); }
    /** 🎁 세트: 세트 아이템 중 없는 것을 할인가로 사고 세트 전체를 장착 */
    @PostMapping("/me/customization/sets/{id}") Object buySet(Authentication a,@RequestHeader("Idempotency-Key") String key,@PathVariable String id) { return service.buySet(account(a),id,key); }
    @PutMapping("/me/customization/equipment") Object equip(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Equip r) { return service.equip(account(a),r.slot(),r.itemId(),key); }
    @PutMapping("/me/customization/drawn-hair") Object drawnHair(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody DrawnHair r) { return service.applyDrawnHair(account(a),r.creationId(),r.expectedRevision(),key); }
    @GetMapping(value="/appearance/drawn-hair/{id}.png",produces=MediaType.IMAGE_PNG_VALUE)
    ResponseEntity<byte[]> drawnHairImage(@PathVariable UUID id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noCache()).contentType(MediaType.IMAGE_PNG).body(service.drawnHairImage(id));
    }
    @PutMapping("/me/customization/drawn-top") Object drawnTop(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody DrawnTop r) { return service.applyDrawnTop(account(a),r.creationId(),r.expectedRevision(),key); }
    @GetMapping(value="/appearance/drawn-top/{id}.png",produces=MediaType.IMAGE_PNG_VALUE)
    ResponseEntity<byte[]> drawnTopImage(@PathVariable UUID id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noCache()).contentType(MediaType.IMAGE_PNG).body(service.drawnTopImage(id));
    }
    @PutMapping("/me/customization/base") Object base(Authentication a,@RequestHeader("Idempotency-Key") String key,@RequestBody Map<String,Object> patch) { return service.base(account(a),patch,key); }
    record OutfitName(@NotBlank String name) {}
    @GetMapping("/me/customization/outfits") Object outfits(Authentication a) { return service.outfits(account(a)); }
    @PostMapping("/me/customization/outfits") org.springframework.http.ResponseEntity<?> saveOutfit(Authentication a,@Valid @RequestBody OutfitName r) {
        return org.springframework.http.ResponseEntity.status(201).body(service.saveOutfit(account(a),r.name()));
    }
    @DeleteMapping("/me/customization/outfits/{id}") org.springframework.http.ResponseEntity<?> deleteOutfit(Authentication a,@PathVariable UUID id) {
        service.deleteOutfit(account(a),id); return org.springframework.http.ResponseEntity.noContent().build();
    }
    @PostMapping("/me/customization/outfits/{id}/wear") Object wearOutfit(Authentication a,@RequestHeader("Idempotency-Key") String key,@PathVariable UUID id) { return service.wearOutfit(account(a),id,key); }
    @PutMapping("/me/customization/house") Object house(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody House r) { return service.house(account(a),r.items(),r.revision(),key); }
}

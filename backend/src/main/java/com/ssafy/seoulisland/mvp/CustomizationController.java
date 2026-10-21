package com.ssafy.seoulisland.mvp;
import java.util.Map;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.core.Authentication;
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
    record House(@NotNull JsonNode items,@Min(0) long revision) {}
    @GetMapping("/customization/items") Object items() { return catalog.all(); }
    @GetMapping("/me/customization") Object state(Authentication a) { return service.state(account(a)); }
    @PutMapping("/me/customization/profile") Object profile(Authentication a,@RequestBody Map<String,Object> look) { return service.initialize(account(a),look); }
    @PostMapping("/me/customization/purchases") Object buy(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Purchase r) { return service.purchase(account(a),r.itemId(),r.count(),key); }
    @PutMapping("/me/customization/equipment") Object equip(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Equip r) { return service.equip(account(a),r.slot(),r.itemId(),key); }
    @PutMapping("/me/customization/house") Object house(Authentication a,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody House r) { return service.house(account(a),r.items(),r.revision(),key); }
}

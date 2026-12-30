package com.motoplanet.shop;

import com.motoplanet.auth.AuthDtos;
import com.motoplanet.auth.JwtTokenService;
import com.motoplanet.auth.UserRole;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/shop")
public class ShopController {

    private final ShopSettingsRepository settingsRepository;
    private final ShopMechanicRepository mechanicRepository;

    public ShopController(
            ShopSettingsRepository settingsRepository,
            ShopMechanicRepository mechanicRepository
    ) {
        this.settingsRepository = settingsRepository;
        this.mechanicRepository = mechanicRepository;
    }

    @GetMapping("/settings")
    public SettingsDto getSettings() {
        ShopSettings s = requireSettings();
        return SettingsDto.from(s);
    }

    @PatchMapping("/settings")
    @Transactional
    public SettingsDto updateSettings(@RequestBody UpdateSettingsRequest request, Authentication auth) {
        requireAdmin(auth);
        ShopSettings s = requireSettings();
        if (request.gstEnabled() != null) s.setGstEnabled(request.gstEnabled());
        if (request.gstPercent() != null && request.gstPercent().compareTo(BigDecimal.ZERO) >= 0) {
            s.setGstPercent(request.gstPercent());
        }
        if (request.tamilWhatsapp() != null) s.setTamilWhatsapp(request.tamilWhatsapp());
        return SettingsDto.from(settingsRepository.save(s));
    }

    @GetMapping("/mechanics")
    public List<MechanicDto> listMechanics(Authentication auth) {
        boolean includeEmail = isAdmin(auth);
        return mechanicRepository.findByActiveTrueOrderByNameAsc().stream()
                .map(m -> MechanicDto.from(m, includeEmail))
                .toList();
    }

    @PostMapping("/mechanics")
    @Transactional
    public ResponseEntity<MechanicDto> addMechanic(@RequestBody CreateMechanicRequest request, Authentication auth) {
        requireAdmin(auth);
        if (request.name() == null || request.name().trim().length() < 2) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter employee name.");
        }
        String normalizedEmail = normalizeEmail(request.email());
        if (normalizedEmail != null) {
            validateEmailUnique(normalizedEmail, null);
        }
        UserRole accessRole = normalizeRole(request.accessRole());

        ShopMechanic m = new ShopMechanic();
        m.setName(request.name().trim());
        m.setSpecialty(cleanOptional(request.specialty()));
        m.setEmail(normalizedEmail);
        m.setAccessRole(accessRole);
        return ResponseEntity.status(HttpStatus.CREATED).body(MechanicDto.from(mechanicRepository.save(m), true));
    }

    @PatchMapping("/mechanics/{id}")
    @Transactional
    public MechanicDto updateMechanic(
            @PathVariable UUID id,
            @RequestBody CreateMechanicRequest request,
            Authentication auth
    ) {
        requireAdmin(auth);
        ShopMechanic m = mechanicRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Employee not found."));
        if (request.name() != null && request.name().trim().length() >= 2) {
            m.setName(request.name().trim());
        }
        if (request.specialty() != null) {
            m.setSpecialty(cleanOptional(request.specialty()));
        }
        if (request.email() != null) {
            String normalizedEmail = normalizeEmail(request.email());
            if (normalizedEmail != null) {
                validateEmailUnique(normalizedEmail, m.getId());
            }
            m.setEmail(normalizedEmail);
        }
        if (request.accessRole() != null) {
            m.setAccessRole(normalizeRole(request.accessRole()));
        }
        return MechanicDto.from(mechanicRepository.save(m), true);
    }

    @DeleteMapping("/mechanics/{id}")
    @Transactional
    public ResponseEntity<Void> removeMechanic(@PathVariable UUID id, Authentication auth) {
        requireAdmin(auth);
        ShopMechanic m = mechanicRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Employee not found."));
        m.setActive(false);
        mechanicRepository.save(m);
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<AuthDtos.ErrorResponse> handleStatus(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(new AuthDtos.ErrorResponse(ex.getReason() != null ? ex.getReason() : "Request failed."));
    }

    private ShopSettings requireSettings() {
        return settingsRepository.findById(1)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Shop settings missing."));
    }

    private boolean isAdmin(Authentication auth) {
        return auth != null
                && auth.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal p
                && p.role() == UserRole.ADMIN;
    }

    private void requireAdmin(Authentication auth) {
        if (!isAdmin(auth)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Owner/Admin access required.");
        }
    }

    private String cleanOptional(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private String normalizeEmail(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        if (!clean.contains("@") || !clean.contains(".") || clean.contains(" ")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid employee email address.");
        }
        return clean;
    }

    private void validateEmailUnique(String email, UUID excludeId) {
        Optional<ShopMechanic> existing = mechanicRepository.findFirstByEmailIgnoreCaseAndActiveTrue(email);
        if (existing.isPresent() && (excludeId == null || !existing.get().getId().equals(excludeId))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "That email is already assigned to another employee.");
        }
    }

    private UserRole normalizeRole(String raw) {
        if (raw == null || raw.isBlank()) return UserRole.MECHANIC;
        if (raw.trim().equalsIgnoreCase("ADMIN")) return UserRole.ADMIN;
        return UserRole.MECHANIC;
    }

    public record SettingsDto(
            String shopName,
            String shopNameTamil,
            String proprietorName,
            String location,
            String phoneWhatsapp,
            String currencySymbol,
            String countryCode,
            boolean gstEnabled,
            BigDecimal gstPercent,
            boolean tamilWhatsapp,
            Instant updatedAt
    ) {
        static SettingsDto from(ShopSettings s) {
            return new SettingsDto(
                    s.getShopName(), s.getShopNameTamil(), s.getProprietorName(),
                    s.getLocation(), s.getPhoneWhatsapp(), s.getCurrencySymbol(),
                    s.getCountryCode(), s.isGstEnabled(), s.getGstPercent(),
                    s.isTamilWhatsapp(), s.getUpdatedAt()
            );
        }
    }

    public record UpdateSettingsRequest(Boolean gstEnabled, BigDecimal gstPercent, Boolean tamilWhatsapp) {}
    public record CreateMechanicRequest(String name, String specialty, String email, String accessRole) {}
    public record MechanicDto(UUID id, String name, String specialty, String email, UserRole accessRole) {
        static MechanicDto from(ShopMechanic m, boolean includeEmail) {
            return new MechanicDto(
                    m.getId(),
                    m.getName(),
                    m.getSpecialty(),
                    includeEmail ? m.getEmail() : null,
                    m.getAccessRole() == null ? UserRole.MECHANIC : m.getAccessRole()
            );
        }
    }
}

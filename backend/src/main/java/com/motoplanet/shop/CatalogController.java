package com.motoplanet.shop;

import com.motoplanet.auth.AuthDtos;
import com.motoplanet.auth.JwtTokenService;
import com.motoplanet.auth.UserAccount;
import com.motoplanet.auth.UserRepository;
import com.motoplanet.auth.UserRole;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/catalog")
public class CatalogController {

    private final BikeModelRepository modelRepository;
    private final PartCatalogItemRepository partRepository;
    private final ServicePackageRepository packageRepository;
    private final ServicePackageItemRepository packageItemRepository;
    private final PartPriceAuditLogRepository auditLogRepository;
    private final ServiceJobRepository jobRepository;
    private final UserRepository userRepository;

    public CatalogController(
            BikeModelRepository modelRepository,
            PartCatalogItemRepository partRepository,
            ServicePackageRepository packageRepository,
            ServicePackageItemRepository packageItemRepository,
            PartPriceAuditLogRepository auditLogRepository,
            ServiceJobRepository jobRepository,
            UserRepository userRepository
    ) {
        this.modelRepository = modelRepository;
        this.partRepository = partRepository;
        this.packageRepository = packageRepository;
        this.packageItemRepository = packageItemRepository;
        this.auditLogRepository = auditLogRepository;
        this.jobRepository = jobRepository;
        this.userRepository = userRepository;
    }

    @GetMapping("/models")
    public List<BikeModelDto> listModels(@RequestParam(required = false) String brand) {
        List<BikeModel> rows = (brand == null || brand.isBlank() || brand.equalsIgnoreCase("ALL"))
                ? modelRepository.findAllByOrderByBrandAscModelNameAsc()
                : modelRepository.findByBrandIgnoreCaseOrderByModelNameAsc(brand.trim());
        return rows.stream().map(BikeModelDto::from).toList();
    }

    @PostMapping("/models")
    @Transactional
    public ResponseEntity<BikeModelDto> createModel(@RequestBody CreateModelRequest request, Authentication auth) {
        requireAdmin(auth);
        if (isBlank(request.brand()) || isBlank(request.modelName())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Brand and model name are required.");
        }
        BikeModel model = new BikeModel();
        model.setBrand(request.brand().trim());
        model.setModelName(request.modelName().trim());
        return ResponseEntity.status(HttpStatus.CREATED).body(BikeModelDto.from(modelRepository.save(model)));
    }

    @GetMapping("/parts")
    @Transactional(readOnly = true)
    public List<PartDto> listParts(
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) String q
    ) {
        List<PartCatalogItem> items = partRepository.findAllByOrderByBrandAscNameAsc();
        String brandFilter = brand == null ? "" : brand.trim();
        String query = q == null ? "" : q.trim().toLowerCase();
        return items.stream()
                .filter(p -> brandFilter.isEmpty() || brandFilter.equalsIgnoreCase("ALL")
                        || p.getBrand().equalsIgnoreCase(brandFilter)
                        || p.getBrand().equalsIgnoreCase("UNIVERSAL"))
                .filter(p -> query.isEmpty()
                        || p.getName().toLowerCase().contains(query)
                        || p.getBrand().toLowerCase().contains(query)
                        || p.getCategory().toLowerCase().contains(query))
                .map(PartDto::from)
                .toList();
    }

    @PostMapping("/parts")
    @Transactional
    public ResponseEntity<PartDto> createPart(@RequestBody CreatePartRequest request, Authentication auth) {
        requireAdmin(auth);
        if (isBlank(request.name()) || request.defaultPrice() == null || request.defaultPrice().compareTo(BigDecimal.ZERO) < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Part name and valid price are required.");
        }
        PartCatalogItem part = new PartCatalogItem();
        if (request.bikeModelId() != null) {
            BikeModel model = modelRepository.findById(request.bikeModelId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Bike model not found."));
            part.setBikeModel(model);
            part.setBrand(model.getBrand());
        } else {
            part.setBrand(isBlank(request.brand()) ? "UNIVERSAL" : request.brand().trim());
        }
        part.setName(request.name().trim());
        part.setCategory(isBlank(request.category()) ? "PART" : request.category().trim().toUpperCase());
        part.setDefaultPrice(request.defaultPrice());
        return ResponseEntity.status(HttpStatus.CREATED).body(PartDto.from(partRepository.save(part)));
    }

    @PatchMapping("/parts/{id}")
    @Transactional
    public PartDto updatePart(
            @PathVariable UUID id,
            @RequestBody UpdatePartRequest request,
            Authentication auth
    ) {
        JwtTokenService.VerifiedPrincipal principal = requireAdmin(auth);
        PartCatalogItem part = partRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Part not found."));

        if (request.name() != null) {
            if (isBlank(request.name())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Part name cannot be empty.");
            }
            part.setName(request.name().trim());
        }
        if (request.clearBikeModel() != null && request.clearBikeModel()) {
            part.setBikeModel(null);
        } else if (request.bikeModelId() != null) {
            BikeModel model = modelRepository.findById(request.bikeModelId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Bike model not found."));
            part.setBikeModel(model);
            if (isBlank(request.brand())) {
                part.setBrand(model.getBrand());
            }
        }
        if (request.brand() != null && !isBlank(request.brand())) {
            part.setBrand(request.brand().trim());
        }
        if (request.category() != null && !isBlank(request.category())) {
            part.setCategory(request.category().trim().toUpperCase());
        }

        BigDecimal oldPrice = part.getDefaultPrice();
        boolean priceChanged = false;
        if (request.defaultPrice() != null) {
            if (request.defaultPrice().compareTo(BigDecimal.ZERO) < 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid non-negative price.");
            }
            if (oldPrice.compareTo(request.defaultPrice()) != 0) {
                part.setDefaultPrice(request.defaultPrice());
                priceChanged = true;
            }
        }

        PartCatalogItem saved = partRepository.save(part);

        if (priceChanged) {
            UserAccount actor = userRepository.findById(principal.userId()).orElse(null);
            PartPriceAuditLog audit = new PartPriceAuditLog();
            audit.setPartItem(saved);
            audit.setPartLabel(saved.getName());
            audit.setOldPrice(oldPrice);
            audit.setNewPrice(saved.getDefaultPrice());
            audit.setUpdatedCatalog(true);
            audit.setChangedBy(actor);
            audit.setChangedByName(actor != null ? actor.getDisplayName() : principal.displayName());
            auditLogRepository.save(audit);
        }

        return PartDto.from(saved);
    }

    @PatchMapping("/parts/{id}/price")
    @Transactional
    public PartDto updatePartPrice(
            @PathVariable UUID id,
            @RequestBody UpdatePartPriceRequest request,
            Authentication auth
    ) {
        JwtTokenService.VerifiedPrincipal principal = requireAdmin(auth);
        if (request.newPrice() == null || request.newPrice().compareTo(BigDecimal.ZERO) < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid non-negative price.");
        }
        PartCatalogItem part = partRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Part not found."));

        BigDecimal oldPrice = part.getDefaultPrice();
        part.setDefaultPrice(request.newPrice());
        PartCatalogItem saved = partRepository.save(part);

        UserAccount actor = userRepository.findById(principal.userId()).orElse(null);
        ServiceJob job = request.jobId() == null ? null : jobRepository.findById(request.jobId()).orElse(null);

        PartPriceAuditLog audit = new PartPriceAuditLog();
        audit.setPartItem(saved);
        audit.setJob(job);
        audit.setPartLabel(saved.getName());
        audit.setOldPrice(oldPrice);
        audit.setNewPrice(request.newPrice());
        audit.setUpdatedCatalog(true);
        audit.setChangedBy(actor);
        audit.setChangedByName(actor != null ? actor.getDisplayName() : principal.displayName());
        auditLogRepository.save(audit);

        return PartDto.from(saved);
    }

    @DeleteMapping("/parts/{id}")
    @Transactional
    public ResponseEntity<Void> deletePart(@PathVariable UUID id, Authentication auth) {
        requireAdmin(auth);
        if (!partRepository.existsById(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Part not found.");
        }
        partRepository.deleteById(id);
        return ResponseEntity.noContent().build();
    }

    @PatchMapping("/categories")
    @Transactional
    public ResponseEntity<Void> renameCategory(@RequestBody RenameCategoryRequest request, Authentication auth) {
        requireAdmin(auth);
        if (isBlank(request.oldName()) || isBlank(request.newName())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Old and new category names are required.");
        }
        String oldCat = request.oldName().trim().toUpperCase();
        String newCat = request.newName().trim().toUpperCase();
        List<PartCatalogItem> items = partRepository.findAllByOrderByBrandAscNameAsc();
        for (PartCatalogItem item : items) {
            if (oldCat.equalsIgnoreCase(item.getCategory())) {
                item.setCategory(newCat);
                partRepository.save(item);
            }
        }
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/categories/{name}")
    @Transactional
    public ResponseEntity<Void> deleteCategory(@PathVariable String name, Authentication auth) {
        requireAdmin(auth);
        String target = name == null ? "" : name.trim().toUpperCase();
        if (target.isEmpty() || "PART".equals(target)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Default 'PART' category cannot be deleted.");
        }
        List<PartCatalogItem> items = partRepository.findAllByOrderByBrandAscNameAsc();
        for (PartCatalogItem item : items) {
            if (target.equalsIgnoreCase(item.getCategory())) {
                item.setCategory("PART");
                partRepository.save(item);
            }
        }
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/packages")
    @Transactional(readOnly = true)
    public List<PackageDto> listPackages() {
        return packageRepository.findAllByOrderByNameAsc().stream()
                .map(this::toPackageDto)
                .toList();
    }

    @PostMapping("/packages")
    @Transactional
    public ResponseEntity<PackageDto> createPackage(@RequestBody CreatePackageRequest request, Authentication auth) {
        requireAdmin(auth);
        if (isBlank(request.name()) || request.items() == null || request.items().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Package name and at least one item are required.");
        }
        ServicePackage pkg = new ServicePackage();
        pkg.setName(request.name().trim());
        pkg.setBrand(isBlank(request.brand()) ? "UNIVERSAL" : request.brand().trim());
        pkg.setDescription(isBlank(request.description()) ? null : request.description().trim());
        ServicePackage saved = packageRepository.save(pkg);

        for (CreatePackageItemRequest itemReq : request.items()) {
            if (isBlank(itemReq.label()) || itemReq.unitPrice() == null || itemReq.unitPrice().compareTo(BigDecimal.ZERO) < 0) {
                continue;
            }
            ServicePackageItem pi = new ServicePackageItem();
            pi.setServicePackage(saved);
            if (itemReq.partItemId() != null) {
                partRepository.findById(itemReq.partItemId()).ifPresent(pi::setPartItem);
            }
            pi.setItemType(itemReq.itemType() != null ? itemReq.itemType() : LineItemType.PART);
            pi.setLabel(itemReq.label().trim());
            pi.setUnitPrice(itemReq.unitPrice());
            pi.setQuantity(Math.max(1, itemReq.quantity() == null ? 1 : itemReq.quantity()));
            packageItemRepository.save(pi);
        }

        return ResponseEntity.status(HttpStatus.CREATED).body(toPackageDto(saved));
    }

    @DeleteMapping("/packages/{id}")
    @Transactional
    public ResponseEntity<Void> deletePackage(@PathVariable UUID id, Authentication auth) {
        requireAdmin(auth);
        if (!packageRepository.existsById(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Package not found.");
        }
        packageRepository.deleteById(id);
        return ResponseEntity.noContent().build();
    }

    private PackageDto toPackageDto(ServicePackage pkg) {
        List<PackageItemDto> items = packageItemRepository.findByServicePackageId(pkg.getId()).stream()
                .map(PackageItemDto::from)
                .toList();
        BigDecimal total = items.stream()
                .map(i -> i.unitPrice().multiply(BigDecimal.valueOf(i.quantity())))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return new PackageDto(pkg.getId(), pkg.getName(), pkg.getBrand(), pkg.getDescription(), total, items);
    }

    @GetMapping("/audit")
    @Transactional(readOnly = true)
    public List<AuditDto> listAuditLog(Authentication auth) {
        requireAdmin(auth);
        return auditLogRepository.findTop100ByOrderByChangedAtDesc().stream()
                .map(AuditDto::from)
                .toList();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<AuthDtos.ErrorResponse> handleStatus(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(new AuthDtos.ErrorResponse(ex.getReason() != null ? ex.getReason() : "Request failed."));
    }

    private JwtTokenService.VerifiedPrincipal requireStaff(Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal p) || !p.role().isStaff()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Shop staff access required.");
        }
        return p;
    }

    private JwtTokenService.VerifiedPrincipal requireAdmin(Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal p) || p.role() != UserRole.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Owner/Admin access required.");
        }
        return p;
    }

    private boolean isBlank(String v) { return v == null || v.trim().isEmpty(); }

    public record BikeModelDto(UUID id, String brand, String modelName) {
        static BikeModelDto from(BikeModel m) { return new BikeModelDto(m.getId(), m.getBrand(), m.getModelName()); }
    }
    public record CreateModelRequest(String brand, String modelName) {}

    public record PartDto(
            UUID id,
            UUID bikeModelId,
            String bikeModelName,
            String brand,
            String name,
            String category,
            BigDecimal defaultPrice,
            Instant updatedAt
    ) {
        static PartDto from(PartCatalogItem p) {
            return new PartDto(
                    p.getId(),
                    p.getBikeModel() == null ? null : p.getBikeModel().getId(),
                    p.getBikeModel() == null ? null : p.getBikeModel().getModelName(),
                    p.getBrand(),
                    p.getName(),
                    p.getCategory(),
                    p.getDefaultPrice(),
                    p.getUpdatedAt()
            );
        }
    }

    public record CreatePartRequest(UUID bikeModelId, String brand, String name, String category, BigDecimal defaultPrice) {}
    public record UpdatePartRequest(
            UUID bikeModelId,
            Boolean clearBikeModel,
            String brand,
            String name,
            String category,
            BigDecimal defaultPrice
    ) {}
    public record UpdatePartPriceRequest(BigDecimal newPrice, UUID jobId) {}
    public record RenameCategoryRequest(String oldName, String newName) {}
    public record CreatePackageItemRequest(UUID partItemId, LineItemType itemType, String label, BigDecimal unitPrice, Integer quantity) {}
    public record CreatePackageRequest(String name, String brand, String description, List<CreatePackageItemRequest> items) {}

    public record PackageItemDto(
            UUID id,
            UUID partItemId,
            LineItemType itemType,
            String label,
            BigDecimal unitPrice,
            int quantity
    ) {
        static PackageItemDto from(ServicePackageItem i) {
            return new PackageItemDto(
                    i.getId(),
                    i.getPartItem() == null ? null : i.getPartItem().getId(),
                    i.getItemType(),
                    i.getLabel(),
                    i.getUnitPrice(),
                    i.getQuantity()
            );
        }
    }

    public record PackageDto(
            UUID id,
            String name,
            String brand,
            String description,
            BigDecimal totalPrice,
            List<PackageItemDto> items
    ) {}

    public record AuditDto(
            UUID id,
            String partLabel,
            BigDecimal oldPrice,
            BigDecimal newPrice,
            boolean updatedCatalog,
            String changedByName,
            Instant changedAt
    ) {
        static AuditDto from(PartPriceAuditLog a) {
            return new AuditDto(
                    a.getId(), a.getPartLabel(), a.getOldPrice(), a.getNewPrice(),
                    a.isUpdatedCatalog(), a.getChangedByName(), a.getChangedAt()
            );
        }
    }
}

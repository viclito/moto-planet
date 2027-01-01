package com.motoplanet.shop;

import java.math.BigDecimal;
import java.util.List;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/public/shop")
public class PublicShopController {

    private static final List<JobStatus> ACTIVE_WORK_STATUSES = List.of(
            JobStatus.RECEIVED,
            JobStatus.PENDING,
            JobStatus.DIAGNOSING,
            JobStatus.WAITING_PARTS,
            JobStatus.IN_PROGRESS
    );

    private final ShopSettingsRepository settingsRepository;
    private final BikeModelRepository bikeModelRepository;
    private final ServicePackageRepository packageRepository;
    private final ServicePackageItemRepository packageItemRepository;
    private final ShopMechanicRepository mechanicRepository;
    private final ServiceJobRepository jobRepository;

    public PublicShopController(
            ShopSettingsRepository settingsRepository,
            BikeModelRepository bikeModelRepository,
            ServicePackageRepository packageRepository,
            ServicePackageItemRepository packageItemRepository,
            ShopMechanicRepository mechanicRepository,
            ServiceJobRepository jobRepository
    ) {
        this.settingsRepository = settingsRepository;
        this.bikeModelRepository = bikeModelRepository;
        this.packageRepository = packageRepository;
        this.packageItemRepository = packageItemRepository;
        this.mechanicRepository = mechanicRepository;
        this.jobRepository = jobRepository;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public PublicShopDto overview() {
        ShopSettings s = settingsRepository.findById(1).orElse(null);
        List<BikeModel> models = bikeModelRepository.findAllByOrderByBrandAscModelNameAsc();
        TreeSet<String> brandSet = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        for (BikeModel m : models) {
            if (m.getBrand() != null && !m.getBrand().isBlank()) {
                brandSet.add(m.getBrand().trim());
            }
        }
        int mechanicCount = mechanicRepository.findByActiveTrueOrderByNameAsc().size();

        List<PublicPackageDto> packages = packageRepository.findAllByOrderByNameAsc().stream()
                .map(pkg -> {
                    List<ServicePackageItem> items = packageItemRepository.findByServicePackageId(pkg.getId());
                    BigDecimal total = items.stream()
                            .map(i -> i.getUnitPrice().multiply(BigDecimal.valueOf(i.getQuantity())))
                            .reduce(BigDecimal.ZERO, BigDecimal::add);
                    List<PublicPackageItemDto> summary = items.stream()
                            .map(i -> new PublicPackageItemDto(i.getLabel(), i.getItemType(), i.getQuantity()))
                            .toList();
                    return new PublicPackageDto(
                            pkg.getId(),
                            pkg.getName(),
                            pkg.getBrand(),
                            pkg.getDescription(),
                            total,
                            items.size(),
                            summary
                    );
                })
                .toList();

        int safeMechanics = Math.max(mechanicCount, 1);
        PublicLiveStatusDto liveStatus = null;
        try {
            int inProgressCount = (int) jobRepository.countByStatusIn(ACTIVE_WORK_STATUSES);
            int readyCount = (int) jobRepository.countByStatusIn(List.of(JobStatus.READY));
            int bikesInShop = inProgressCount + readyCount;
            String availability;
            if (inProgressCount <= safeMechanics) {
                availability = "AVAILABLE";
            } else if (inProgressCount <= safeMechanics * 2) {
                availability = "BUSY";
            } else {
                availability = "FULL";
            }
            liveStatus = new PublicLiveStatusDto(bikesInShop, inProgressCount, readyCount, availability);
        } catch (Exception ignored) {
            // Keep liveStatus null so the website cleanly hides the counter if unavailable.
        }

        List<PublicModelDto> publicModels = models.stream()
                .filter(m -> m.getBrand() != null && !m.getBrand().isBlank()
                        && m.getModelName() != null && !m.getModelName().isBlank())
                .map(m -> new PublicModelDto(m.getBrand().trim(), m.getModelName().trim()))
                .toList();

        return new PublicShopDto(
                s == null ? "Moto Planet - Work & Service" : s.getShopName(),
                s == null ? "மோட்டோ பிளானட்" : s.getShopNameTamil(),
                s == null ? "J. Vigin" : s.getProprietorName(),
                s == null ? "Keezh Pammam, Marthandam" : s.getLocation(),
                s == null ? "+916382073358" : s.getPhoneWhatsapp(),
                s == null ? "₹" : s.getCurrencySymbol(),
                s == null ? "+91" : s.getCountryCode(),
                List.copyOf(brandSet),
                publicModels,
                models.size(),
                safeMechanics,
                packages,
                liveStatus
        );
    }

    public record PublicLiveStatusDto(
            int bikesInShop,
            int bikesInProgress,
            int readyForPickup,
            String status
    ) {}

    public record PublicPackageItemDto(String label, LineItemType itemType, int quantity) {}

    public record PublicPackageDto(
            UUID id,
            String name,
            String brand,
            String description,
            BigDecimal totalPrice,
            int itemCount,
            List<PublicPackageItemDto> items
    ) {}

    public record PublicModelDto(String brand, String modelName) {}

    public record PublicShopDto(
            String shopName,
            String shopNameTamil,
            String proprietorName,
            String location,
            String phoneWhatsapp,
            String currencySymbol,
            String countryCode,
            List<String> brands,
            List<PublicModelDto> models,
            int modelCount,
            int mechanicCount,
            List<PublicPackageDto> packages,
            PublicLiveStatusDto liveStatus
    ) {}
}

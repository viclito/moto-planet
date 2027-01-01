package com.motoplanet.shop;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/public/track")
public class PublicTrackingController {

    private final ServiceJobRepository jobRepository;
    private final ServiceRequestRepository requestRepository;
    private final JobStatusEventRepository eventRepository;
    private final JobLineItemRepository lineItemRepository;
    private final ShopSettingsRepository settingsRepository;

    public PublicTrackingController(
            ServiceJobRepository jobRepository,
            ServiceRequestRepository requestRepository,
            JobStatusEventRepository eventRepository,
            JobLineItemRepository lineItemRepository,
            ShopSettingsRepository settingsRepository
    ) {
        this.jobRepository = jobRepository;
        this.requestRepository = requestRepository;
        this.eventRepository = eventRepository;
        this.lineItemRepository = lineItemRepository;
        this.settingsRepository = settingsRepository;
    }

    @GetMapping("/{token}")
    @Transactional(readOnly = true)
    public PublicTrackDto track(@PathVariable String token) {
        if (token == null || token.trim().length() < 4) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Tracking link not found.");
        }
        String cleanToken = token.trim();
        String shortCode = normalizeShortCode(cleanToken);
        ShopSettings s = settingsRepository.findById(1).orElse(null);

        Optional<ServiceJob> maybeJob = jobRepository.findByTrackingToken(cleanToken)
                .or(() -> jobRepository.findFirstByJobCodeIgnoreCase(shortCode));
        if (maybeJob.isEmpty()) {
            ServiceRequest sr = requestRepository.findByTrackingToken(cleanToken)
                    .or(() -> requestRepository.findFirstByRequestCodeIgnoreCase(shortCode))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Tracking link not found."));
            return new PublicTrackDto(
                    "BOOKING",
                    sr.getRequestCode(),
                    sr.getRequestCode(),
                    (sr.getMake() + " " + sr.getModel()).trim(),
                    sr.getPlateNumber(),
                    sr.getComplaints(),
                    sr.getComplaints(),
                    sr.getServicePackage() == null ? null : sr.getServicePackage().getName(),
                    JobType.GENERAL_SERVICE,
                    sr.getStatus().name(),
                    sr.getStatus().name(),
                    sr.getExpectedArrivalAt(),
                    sr.getArrivalSlot(),
                    sr.getStaffNote(),
                    sr.getAcceptedAt(),
                    sr.getCreatedAt(),
                    null, null, null, null,
                    BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                    PaymentStatus.UNPAID,
                    List.of(),
                    List.of(),
                    s == null ? "Moto Planet - Work & Service" : s.getShopName(),
                    s == null ? "மோட்டோ பிளானட்" : s.getShopNameTamil(),
                    s == null ? "Keezh Pammam, Marthandam" : s.getLocation(),
                    s == null ? "+916382073358" : s.getPhoneWhatsapp(),
                    s == null ? "₹" : s.getCurrencySymbol()
            );
        }

        ServiceJob job = maybeJob.get();
        List<TimelineEntry> timeline = eventRepository.findByJobIdOrderByChangedAtAsc(job.getId()).stream()
                .map(e -> new TimelineEntry(e.getStatus(), e.getNote(), e.getChangedAt()))
                .toList();

        List<BillLineSummary> items = lineItemRepository.findByJobIdOrderByCreatedAtAsc(job.getId()).stream()
                .map(i -> new BillLineSummary(i.getItemType(), i.getLabelSnapshot(), i.getQuantity(), i.getLineTotal()))
                .toList();

        String bikeLabel = job.getVehicle() == null
                ? "Motorcycle"
                : job.getVehicle().getMake() + " " + job.getVehicle().getModel();

        // Zero customer phone/PII exposed on public tracking endpoint!
        return new PublicTrackDto(
                "JOB",
                null,
                job.getJobCode(),
                bikeLabel,
                job.getVehicle() == null ? null : job.getVehicle().getPlateNumber(),
                job.getTitle(),
                job.getDescription(),
                null,
                job.getJobType(),
                null,
                job.getStatus().name(),
                null, null, null, null, job.getCreatedAt(),
                job.getReceivedAt(),
                job.getPromisedAt(),
                job.getDeliveredAt(),
                job.getEstimatedCost(),
                job.getDiscountAmount(),
                job.getTotalAmount(),
                job.getGstAmount(),
                job.getPaymentStatus(),
                timeline,
                items,
                s == null ? "Moto Planet - Work & Service" : s.getShopName(),
                s == null ? "மோட்டோ பிளானட்" : s.getShopNameTamil(),
                s == null ? "Keezh Pammam, Marthandam" : s.getLocation(),
                s == null ? "+916382073358" : s.getPhoneWhatsapp(),
                s == null ? "₹" : s.getCurrencySymbol()
        );
    }

    private String normalizeShortCode(String raw) {
        String upper = raw.trim().toUpperCase(java.util.Locale.ROOT);
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^(BK|MP)-?(\\d{4,6})$").matcher(upper);
        return m.matches() ? m.group(1) + "-" + m.group(2) : upper;
    }

    public record TimelineEntry(JobStatus status, String note, Instant changedAt) {}
    public record BillLineSummary(LineItemType itemType, String label, int quantity, BigDecimal lineTotal) {}
    public record PublicTrackDto(
            String kind,
            String requestCode,
            String jobCode,
            String bikeLabel,
            String plateNumber,
            String title,
            String complaints,
            String packageName,
            JobType jobType,
            String bookingStatus,
            String status,
            Instant expectedArrivalAt,
            String arrivalSlot,
            String staffNote,
            Instant acceptedAt,
            Instant createdAt,
            Instant receivedAt,
            Instant promisedAt,
            Instant deliveredAt,
            BigDecimal estimatedCost,
            BigDecimal discountAmount,
            BigDecimal totalAmount,
            BigDecimal gstAmount,
            PaymentStatus paymentStatus,
            List<TimelineEntry> timeline,
            List<BillLineSummary> items,
            String shopName,
            String shopNameTamil,
            String shopLocation,
            String shopPhone,
            String currencySymbol
    ) {}
}

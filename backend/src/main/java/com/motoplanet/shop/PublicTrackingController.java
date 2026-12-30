package com.motoplanet.shop;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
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
    private final JobStatusEventRepository eventRepository;
    private final JobLineItemRepository lineItemRepository;
    private final ShopSettingsRepository settingsRepository;

    public PublicTrackingController(
            ServiceJobRepository jobRepository,
            JobStatusEventRepository eventRepository,
            JobLineItemRepository lineItemRepository,
            ShopSettingsRepository settingsRepository
    ) {
        this.jobRepository = jobRepository;
        this.eventRepository = eventRepository;
        this.lineItemRepository = lineItemRepository;
        this.settingsRepository = settingsRepository;
    }

    @GetMapping("/{token}")
    @Transactional(readOnly = true)
    public PublicTrackDto track(@PathVariable String token) {
        if (token == null || token.trim().length() < 8) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Tracking link not found.");
        }
        ServiceJob job = jobRepository.findByTrackingToken(token.trim())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Tracking link not found."));

        ShopSettings s = settingsRepository.findById(1).orElse(null);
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
                job.getJobCode(),
                bikeLabel,
                job.getTitle(),
                job.getJobType(),
                job.getStatus(),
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

    public record TimelineEntry(JobStatus status, String note, Instant changedAt) {}
    public record BillLineSummary(LineItemType itemType, String label, int quantity, BigDecimal lineTotal) {}
    public record PublicTrackDto(
            String jobCode,
            String bikeLabel,
            String title,
            JobType jobType,
            JobStatus status,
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

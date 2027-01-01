package com.motoplanet.shop;

import com.motoplanet.auth.AuthDtos;
import com.motoplanet.auth.JwtTokenService;
import com.motoplanet.auth.UserAccount;
import com.motoplanet.auth.UserRepository;
import com.motoplanet.auth.UserRole;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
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
@RequestMapping("/api/requests")
public class ServiceRequestController {

    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Kolkata");
    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH).withZone(SHOP_ZONE);

    private final ServiceRequestRepository requestRepository;
    private final ServiceJobRepository jobRepository;
    private final CustomerRepository customerRepository;
    private final BikeModelRepository bikeModelRepository;
    private final VehicleRepository vehicleRepository;
    private final ServicePackageRepository packageRepository;
    private final ServicePackageItemRepository packageItemRepository;
    private final PartCatalogItemRepository partItemRepository;
    private final JobLineItemRepository lineItemRepository;
    private final JobStatusEventRepository statusEventRepository;
    private final ShopSettingsRepository settingsRepository;
    private final UserRepository userRepository;
    private final SimpMessagingTemplate messagingTemplate;
    private final String publicBaseUrl;

    public ServiceRequestController(
            ServiceRequestRepository requestRepository,
            ServiceJobRepository jobRepository,
            CustomerRepository customerRepository,
            BikeModelRepository bikeModelRepository,
            VehicleRepository vehicleRepository,
            ServicePackageRepository packageRepository,
            ServicePackageItemRepository packageItemRepository,
            PartCatalogItemRepository partItemRepository,
            JobLineItemRepository lineItemRepository,
            JobStatusEventRepository statusEventRepository,
            ShopSettingsRepository settingsRepository,
            UserRepository userRepository,
            SimpMessagingTemplate messagingTemplate,
            @Value("${app.public-base-url:http://localhost:5174}") String publicBaseUrl
    ) {
        this.requestRepository = requestRepository;
        this.jobRepository = jobRepository;
        this.customerRepository = customerRepository;
        this.bikeModelRepository = bikeModelRepository;
        this.vehicleRepository = vehicleRepository;
        this.packageRepository = packageRepository;
        this.packageItemRepository = packageItemRepository;
        this.partItemRepository = partItemRepository;
        this.lineItemRepository = lineItemRepository;
        this.statusEventRepository = statusEventRepository;
        this.settingsRepository = settingsRepository;
        this.userRepository = userRepository;
        this.messagingTemplate = messagingTemplate;
        this.publicBaseUrl = publicBaseUrl.replaceAll("/+$", "");
    }

    @GetMapping
    @Transactional(readOnly = true)
    public RequestListResponse list(
            @RequestParam(defaultValue = "false") boolean includeHistory,
            Authentication auth
    ) {
        requireStaff(auth);
        List<ServiceRequest> rows = includeHistory
                ? requestRepository.findAllByOrderByExpectedArrivalAtAsc()
                : requestRepository.findByStatusInOrderByExpectedArrivalAtAsc(
                        List.of(ServiceRequestStatus.NEW, ServiceRequestStatus.ACCEPTED)
                );

        List<ServiceRequestDto> sorted = rows.stream()
                .sorted(Comparator
                        .comparingInt((ServiceRequest r) -> switch (r.getStatus()) {
                            case NEW -> 0;
                            case ACCEPTED -> 1;
                            case ARRIVED -> 2;
                            case DECLINED -> 3;
                        })
                        .thenComparing(ServiceRequest::getExpectedArrivalAt))
                .limit(100)
                .map(this::toDto)
                .toList();

        return new RequestListResponse(
                sorted,
                requestRepository.countByStatus(ServiceRequestStatus.NEW),
                requestRepository.countByStatus(ServiceRequestStatus.ACCEPTED),
                requestRepository.countByStatus(ServiceRequestStatus.ARRIVED),
                requestRepository.countByStatus(ServiceRequestStatus.DECLINED)
        );
    }

    @PatchMapping("/{id}/accept")
    @Transactional
    public ServiceRequestDto accept(
            @PathVariable UUID id,
            @RequestBody(required = false) NoteRequest body,
            Authentication auth
    ) {
        JwtTokenService.VerifiedPrincipal principal = requireStaff(auth);
        ServiceRequest sr = requestRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking request not found."));
        if (sr.getStatus() != ServiceRequestStatus.NEW) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Cannot accept a request with status " + sr.getStatus() + ".");
        }
        UserAccount actor = userRepository.findById(principal.userId()).orElse(null);
        sr.setStatus(ServiceRequestStatus.ACCEPTED);
        sr.setAcceptedBy(actor);
        sr.setAcceptedAt(Instant.now());
        if (body != null && !isBlank(body.staffNote())) {
            sr.setStaffNote(trimCap(body.staffNote(), 240));
        }
        return toDto(requestRepository.save(sr));
    }

    @PatchMapping("/{id}/decline")
    @Transactional
    public ServiceRequestDto decline(
            @PathVariable UUID id,
            @RequestBody(required = false) NoteRequest body,
            Authentication auth
    ) {
        requireStaff(auth);
        ServiceRequest sr = requestRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking request not found."));
        if (sr.getStatus() == ServiceRequestStatus.ARRIVED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This bike has already arrived and been checked in.");
        }
        sr.setStatus(ServiceRequestStatus.DECLINED);
        if (body != null && !isBlank(body.staffNote())) {
            sr.setStaffNote(trimCap(body.staffNote(), 240));
        }
        return toDto(requestRepository.save(sr));
    }

    @PostMapping("/{id}/arrived")
    @Transactional
    public ResponseEntity<ArrivedResponse> markArrived(
            @PathVariable UUID id,
            @RequestBody(required = false) ArrivedRequest body,
            Authentication auth
    ) {
        JwtTokenService.VerifiedPrincipal principal = requireStaff(auth);
        ServiceRequest sr = requestRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking request not found."));
        if (sr.getStatus() == ServiceRequestStatus.ARRIVED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This booking has already been checked in to the floor.");
        }
        if (sr.getStatus() == ServiceRequestStatus.DECLINED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Declined requests cannot be checked in.");
        }

        String rawPlate = (body != null && !isBlank(body.plateNumber())) ? body.plateNumber() : sr.getPlateNumber();
        if (isBlank(rawPlate)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the bike registration plate number before checking it in.");
        }
        String cleanPlate = rawPlate.trim().toUpperCase(Locale.ROOT);

        UserAccount actor = userRepository.findById(principal.userId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account not found."));

        String phone = normalizePhone(sr.getCustomerPhone());
        Customer customer = customerRepository.findFirstByPhoneWhatsapp(phone).orElseGet(Customer::new);
        customer.setName(sr.getCustomerName().trim());
        customer.setPhoneWhatsapp(phone);
        customer = customerRepository.save(customer);

        String make = sr.getMake().trim();
        String model = sr.getModel().trim();
        boolean saveModelToCatalog = body != null && Boolean.TRUE.equals(body.saveModelToCatalog());
        BikeModel bm = bikeModelRepository.findByBrandIgnoreCaseOrderByModelNameAsc(make).stream()
                .filter(m -> m.getModelName().equalsIgnoreCase(model))
                .findFirst()
                .orElse(null);
        if (bm == null && saveModelToCatalog) {
            BikeModel created = new BikeModel();
            created.setBrand(make);
            created.setModelName(model);
            bm = bikeModelRepository.save(created);
        }

        Vehicle vehicle = vehicleRepository.findFirstByPlateNumberIgnoreCase(cleanPlate).orElseGet(Vehicle::new);
        if (vehicle.getId() == null) {
            vehicle.setOwner(actor);
            vehicle.setPlateNumber(cleanPlate);
            vehicle.setModelYear(2024);
        }
        vehicle.setCustomerRecord(customer);
        vehicle.setBikeModel(bm);
        vehicle.setMake(make);
        vehicle.setModel(model);
        if (body != null && body.mileageKm() != null && body.mileageKm() >= 0) {
            vehicle.setMileageKm(body.mileageKm());
        }
        vehicle = vehicleRepository.save(vehicle);

        String complaints = (body != null && !isBlank(body.description()))
                ? trimCap(body.description(), 2000)
                : sr.getComplaints().trim();
        String title = complaints.length() > 120 ? complaints.substring(0, 117) + "..." : complaints;

        ServiceJob job = new ServiceJob();
        job.setJobCode("MP-" + ThreadLocalRandom.current().nextInt(1000, 9999));
        job.setTrackingToken(sr.getTrackingToken()); // Reuse customer's single tracking token!
        job.setCustomer(actor);
        job.setCustomerRecord(customer);
        job.setVehicle(vehicle);
        job.setAssignedMechanic(actor);
        job.setAssignedMechanicLabel(body == null || isBlank(body.assignedMechanicLabel())
                ? "J. Vigin (Owner)"
                : body.assignedMechanicLabel().trim());
        job.setTitle(title);
        job.setDescription(complaints);
        job.setStatus(JobStatus.RECEIVED);
        job.setJobType(body != null && body.jobType() != null ? body.jobType() : JobType.GENERAL_SERVICE);
        job.setPriority(body != null && body.priority() != null ? body.priority() : JobPriority.NORMAL);
        job.setEstimatedCost(body != null && body.estimatedCost() != null && body.estimatedCost().compareTo(BigDecimal.ZERO) >= 0
                ? body.estimatedCost() : null);
        job.setPromisedAt(body != null ? body.promisedAt() : null);
        job.setReceivedAt(Instant.now());
        job = jobRepository.save(job);

        JobStatusEvent ev = new JobStatusEvent();
        ev.setJob(job);
        ev.setStatus(JobStatus.RECEIVED);
        ev.setNote("Bike arrived from booking " + sr.getRequestCode());
        ev.setChangedBy(actor);
        statusEventRepository.save(ev);

        boolean clearPackage = body != null && Boolean.TRUE.equals(body.clearPackage());
        ServicePackage chosenPkg = clearPackage
                ? null
                : (body != null && body.packageId() != null)
                        ? packageRepository.findById(body.packageId()).orElse(sr.getServicePackage())
                        : sr.getServicePackage();
        boolean addedItems = false;
        if (chosenPkg != null) {
            List<ServicePackageItem> pkgItems = packageItemRepository.findByServicePackageId(chosenPkg.getId());
            for (ServicePackageItem pi : pkgItems) {
                BigDecimal price = (pi.getPartItem() != null) ? pi.getPartItem().getDefaultPrice() : pi.getUnitPrice();
                int qty = Math.max(1, pi.getQuantity());
                JobLineItem line = new JobLineItem();
                line.setJob(job);
                line.setPartItem(pi.getPartItem());
                line.setItemType(pi.getItemType());
                line.setLabelSnapshot(pi.getLabel());
                line.setUnitPriceSnapshot(price);
                line.setQuantity(qty);
                line.recalculateTotal();
                lineItemRepository.save(line);
                addedItems = true;
            }
        }

        if (body != null && body.initialParts() != null) {
            for (InitialPartItem item : body.initialParts()) {
                if (item == null || item.partItemId() == null) continue;
                PartCatalogItem part = partItemRepository.findById(item.partItemId()).orElse(null);
                if (part == null) continue;
                int qty = (item.quantity() != null && item.quantity() > 0) ? item.quantity() : 1;
                JobLineItem line = new JobLineItem();
                line.setJob(job);
                line.setPartItem(part);
                line.setItemType(LineItemType.PART);
                line.setLabelSnapshot(part.getName());
                line.setUnitPriceSnapshot(part.getDefaultPrice());
                line.setQuantity(qty);
                line.recalculateTotal();
                lineItemRepository.save(line);
                addedItems = true;
            }
        }

        if (addedItems) {
            recalculateTotals(job);
        }

        sr.setStatus(ServiceRequestStatus.ARRIVED);
        sr.setPlateNumber(cleanPlate);
        sr.setConvertedJob(job);
        sr.setArrivedAt(Instant.now());
        if (sr.getAcceptedBy() == null) sr.setAcceptedBy(actor);
        if (sr.getAcceptedAt() == null) sr.setAcceptedAt(Instant.now());
        sr = requestRepository.save(sr);

        ServiceJobController.ServiceJobDto jobDto = toJobDto(job);
        messagingTemplate.convertAndSend("/topic/jobs", jobDto);
        return ResponseEntity.status(HttpStatus.CREATED).body(new ArrivedResponse(toDto(sr), jobDto));
    }

    @GetMapping("/{id}/whatsapp-link")
    @Transactional(readOnly = true)
    public ServiceJobController.WhatsappLinkDto whatsappLink(@PathVariable UUID id, Authentication auth) {
        requireStaff(auth);
        ServiceRequest sr = requestRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking request not found."));
        ShopSettings s = settingsRepository.findById(1).orElse(null);
        boolean useTamil = s != null && s.isTamilWhatsapp();
        String trackUrl = publicBaseUrl + "/track/" + sr.getTrackingToken();
        String dateLabel = DATE_FMT.format(sr.getExpectedArrivalAt());
        String slot = isBlank(sr.getArrivalSlot()) ? "" : " (" + sr.getArrivalSlot() + ")";

        StringBuilder sb = new StringBuilder();
        if (useTamil) {
            sb.append("வணக்கம் ").append(sr.getCustomerName()).append(",\n");
            sb.append("மோட்டோ பிளானட் - Work & Service (Marthandam)\n\n");
            sb.append("Bike: ").append(sr.getMake()).append(" ").append(sr.getModel()).append("\n");
            sb.append("Booking ID: ").append(sr.getRequestCode()).append("\n");
            if (sr.getStatus() == ServiceRequestStatus.ACCEPTED) {
                sb.append("உங்கள் பதிவு ஏற்கப்பட்டது! வருகை நேரம்: ").append(dateLabel).append(slot).append(".\n");
            } else if (sr.getStatus() == ServiceRequestStatus.DECLINED) {
                sb.append("மன்னிக்கவும், இந்த நேரத்தில் பதிவு ஏற்க முடியவில்லை.\n");
            } else {
                sb.append("வருகை நேரம்: ").append(dateLabel).append(slot).append("\n");
            }
        } else {
            sb.append("Hi ").append(sr.getCustomerName()).append(",\n");
            sb.append("Moto Planet - Work & Service, Marthandam\n\n");
            sb.append("Bike: ").append(sr.getMake()).append(" ").append(sr.getModel()).append("\n");
            sb.append("Booking ID: ").append(sr.getRequestCode()).append("\n");
            if (sr.getStatus() == ServiceRequestStatus.ACCEPTED) {
                sb.append("Your booking is ACCEPTED! Please bring your bike on ").append(dateLabel).append(slot).append(".\n");
            } else if (sr.getStatus() == ServiceRequestStatus.DECLINED) {
                sb.append("Sorry, we could not accept this booking slot right now.\n");
            } else {
                sb.append("Expected arrival: ").append(dateLabel).append(slot).append("\n");
            }
        }
        if (!isBlank(sr.getStaffNote())) {
            sb.append("Note: ").append(sr.getStaffNote()).append("\n");
        }
        sb.append("\nTrack booking & live service status:\n").append(trackUrl);

        String message = sb.toString();
        String digits = sr.getCustomerPhone().replaceAll("\\D", "");
        if (digits.length() == 10) digits = "91" + digits;
        String url = "https://wa.me/" + digits + "?text=" + URLEncoder.encode(message, StandardCharsets.UTF_8);
        return new ServiceJobController.WhatsappLinkDto(url, message, trackUrl);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<AuthDtos.ErrorResponse> handleStatus(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(new AuthDtos.ErrorResponse(ex.getReason() != null ? ex.getReason() : "Request failed."));
    }

    private void recalculateTotals(ServiceJob job) {
        BigDecimal subtotal = lineItemRepository.findByJobIdOrderByCreatedAtAsc(job.getId()).stream()
                .map(JobLineItem::getLineTotal)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
        ShopSettings s = settingsRepository.findById(1).orElse(null);
        BigDecimal gst = BigDecimal.ZERO;
        if (s != null && s.isGstEnabled() && s.getGstPercent().compareTo(BigDecimal.ZERO) > 0) {
            gst = subtotal.multiply(s.getGstPercent()).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        }
        job.setGstAmount(gst);
        job.setTotalAmount(subtotal.add(gst).setScale(2, RoundingMode.HALF_UP));
        jobRepository.save(job);
    }

    private ServiceJobController.ServiceJobDto toJobDto(ServiceJob j) {
        List<ServiceJobController.LineItemDto> items = lineItemRepository.findByJobIdOrderByCreatedAtAsc(j.getId()).stream()
                .map(ServiceJobController.LineItemDto::from)
                .toList();
        String vehicleLabel = j.getVehicle() == null ? null : j.getVehicle().getMake() + " " + j.getVehicle().getModel();
        String plate = j.getVehicle() == null ? null : j.getVehicle().getPlateNumber();
        String brand = j.getVehicle() == null ? null : j.getVehicle().getMake();
        String custName = j.getCustomerRecord() != null ? j.getCustomerRecord().getName() : j.getCustomer().getDisplayName();
        String custPhone = j.getCustomerRecord() == null ? null : j.getCustomerRecord().getPhoneWhatsapp();
        String trackingUrl = j.getTrackingToken() == null ? null : publicBaseUrl + "/track/" + j.getTrackingToken();

        return new ServiceJobController.ServiceJobDto(
                j.getId(), j.getJobCode(), j.getTrackingToken(), trackingUrl,
                j.getCustomer().getId(), custName, custPhone,
                j.getVehicle() == null ? null : j.getVehicle().getId(),
                vehicleLabel, brand, plate,
                j.getAssignedMechanicLabel() != null ? j.getAssignedMechanicLabel() : null,
                j.getTitle(), j.getDescription(), j.getStatus(), j.getJobType(), j.getPriority(),
                j.getEstimatedCost(), j.getDiscountAmount(), j.getGstAmount(), j.getTotalAmount(),
                j.getPaymentStatus(), j.getPaymentMethod(), j.getPaidAmount(),
                j.getReceivedAt(), j.getPromisedAt(), j.getDeliveredAt(), j.getLastWhatsappSentAt(),
                j.getCreatedAt(), j.getUpdatedAt(), items
        );
    }

    private ServiceRequestDto toDto(ServiceRequest sr) {
        String make = sr.getMake() == null ? "" : sr.getMake().trim();
        String model = sr.getModel() == null ? "" : sr.getModel().trim();
        boolean inCatalog = bikeModelRepository.findByBrandIgnoreCaseOrderByModelNameAsc(make).stream()
                .anyMatch(m -> m.getModelName().equalsIgnoreCase(model));

        String rawPhone = sr.getCustomerPhone() == null ? "" : sr.getCustomerPhone();
        String digits = rawPhone.replaceAll("\\D", "");
        Customer phoneCust = null;
        if (digits.length() >= 10) {
            String last10 = digits.substring(digits.length() - 10);
            String norm = normalizePhone(rawPhone);
            phoneCust = customerRepository.findFirstByPhoneWhatsapp(norm).orElseGet(() ->
                    customerRepository.findAllByOrderByUpdatedAtDesc().stream()
                            .filter(c -> {
                                String d = c.getPhoneWhatsapp() == null ? "" : c.getPhoneWhatsapp().replaceAll("\\D", "");
                                return d.length() >= 10 && d.endsWith(last10);
                            })
                            .findFirst()
                            .orElse(null)
            );
        }

        String plateKey = normalizePlateKey(sr.getPlateNumber());
        Vehicle plateVehicle = plateKey.length() < 6 ? null : vehicleRepository.findAllByOrderByCreatedAtDesc().stream()
                .filter(v -> normalizePlateKey(v.getPlateNumber()).equals(plateKey))
                .findFirst()
                .orElse(null);

        ExistingCustomerDto existingCustomer = null;
        if (phoneCust != null || plateVehicle != null) {
            java.util.Set<UUID> custIds = new java.util.HashSet<>();
            if (phoneCust != null) custIds.add(phoneCust.getId());
            if (plateVehicle != null && plateVehicle.getCustomerRecord() != null) {
                custIds.add(plateVehicle.getCustomerRecord().getId());
            }
            final UUID vehId = plateVehicle == null ? null : plateVehicle.getId();
            List<ServiceJob> matchedJobs = jobRepository.findAllByOrderByCreatedAtDesc().stream()
                    .filter(j -> (j.getCustomerRecord() != null && custIds.contains(j.getCustomerRecord().getId()))
                            || (vehId != null && j.getVehicle() != null && vehId.equals(j.getVehicle().getId())))
                    .toList();
            String matchedName = phoneCust != null
                    ? phoneCust.getName()
                    : (plateVehicle != null && plateVehicle.getCustomerRecord() != null
                            ? plateVehicle.getCustomerRecord().getName()
                            : sr.getCustomerName());
            String matchedBy = (phoneCust != null && plateVehicle != null)
                    ? "BOTH"
                    : phoneCust != null ? "PHONE" : "PLATE";
            Instant lastVisit = matchedJobs.isEmpty() ? null : matchedJobs.get(0).getCreatedAt();
            existingCustomer = new ExistingCustomerDto(matchedName, matchedBy, matchedJobs.size(), lastVisit);
        }

        return new ServiceRequestDto(
                sr.getId(),
                sr.getRequestCode(),
                sr.getTrackingToken(),
                publicBaseUrl + "/track/" + sr.getTrackingToken(),
                sr.getCustomerName(),
                sr.getCustomerPhone(),
                sr.getMake(),
                sr.getModel(),
                (sr.getMake() + " " + sr.getModel()).trim(),
                sr.getPlateNumber(),
                sr.getComplaints(),
                sr.getServicePackage() == null ? null : sr.getServicePackage().getId(),
                sr.getServicePackage() == null ? null : sr.getServicePackage().getName(),
                sr.getExpectedArrivalAt(),
                sr.getArrivalSlot(),
                sr.getStatus(),
                sr.getAcceptedBy() == null ? null : sr.getAcceptedBy().getDisplayName(),
                sr.getAcceptedAt(),
                sr.getStaffNote(),
                sr.getConvertedJob() == null ? null : sr.getConvertedJob().getId(),
                sr.getArrivedAt(),
                sr.getCreatedAt(),
                sr.getUpdatedAt(),
                inCatalog,
                existingCustomer
        );
    }

    private String normalizePlateKey(String raw) {
        return raw == null ? "" : raw.replaceAll("[^a-zA-Z0-9]", "").toUpperCase(Locale.ROOT);
    }

    private JwtTokenService.VerifiedPrincipal requirePrincipal(Authentication authentication) {
        if (authentication == null || !(authentication.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal principal)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required.");
        }
        return principal;
    }

    private JwtTokenService.VerifiedPrincipal requireStaff(Authentication authentication) {
        JwtTokenService.VerifiedPrincipal principal = requirePrincipal(authentication);
        if (!principal.role().isStaff()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Shop staff access required.");
        }
        return principal;
    }

    private JwtTokenService.VerifiedPrincipal requireAdmin(Authentication authentication) {
        JwtTokenService.VerifiedPrincipal principal = requirePrincipal(authentication);
        if (principal.role() != UserRole.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Owner/Admin access required.");
        }
        return principal;
    }

    private String normalizePhone(String raw) {
        String digits = raw.replaceAll("\\D", "");
        if (digits.length() == 10) return "+91" + digits;
        if (digits.startsWith("91") && digits.length() == 12) return "+" + digits;
        return raw.trim();
    }

    private boolean isBlank(String s) { return s == null || s.trim().isEmpty(); }
    private String trimCap(String s, int max) {
        String clean = s.trim();
        return clean.length() > max ? clean.substring(0, max) : clean;
    }

    public record NoteRequest(String staffNote) {}
    public record InitialPartItem(UUID partItemId, Integer quantity) {}
    public record ArrivedRequest(
            String plateNumber,
            Integer mileageKm,
            String assignedMechanicLabel,
            Instant promisedAt,
            BigDecimal estimatedCost,
            JobType jobType,
            JobPriority priority,
            UUID packageId,
            Boolean clearPackage,
            String description,
            List<InitialPartItem> initialParts,
            Boolean saveModelToCatalog
    ) {}
    public record ExistingCustomerDto(
            String customerName,
            String matchedBy,
            long visitCount,
            Instant lastVisitAt
    ) {}
    public record ServiceRequestDto(
            UUID id,
            String requestCode,
            String trackingToken,
            String trackingUrl,
            String customerName,
            String customerPhone,
            String make,
            String model,
            String bikeLabel,
            String plateNumber,
            String complaints,
            UUID packageId,
            String packageName,
            Instant expectedArrivalAt,
            String arrivalSlot,
            ServiceRequestStatus status,
            String acceptedByName,
            Instant acceptedAt,
            String staffNote,
            UUID convertedJobId,
            Instant arrivedAt,
            Instant createdAt,
            Instant updatedAt,
            boolean modelInCatalog,
            ExistingCustomerDto existingCustomer
    ) {}
    public record RequestListResponse(
            List<ServiceRequestDto> requests,
            long newCount,
            long acceptedCount,
            long arrivedCount,
            long declinedCount
    ) {}
    public record ArrivedResponse(ServiceRequestDto request, ServiceJobController.ServiceJobDto job) {}
}

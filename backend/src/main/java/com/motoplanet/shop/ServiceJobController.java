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
import java.security.SecureRandom;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.HexFormat;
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
@RequestMapping("/api/jobs")
public class ServiceJobController {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Kolkata");

    private final ServiceJobRepository jobRepository;
    private final VehicleRepository vehicleRepository;
    private final CustomerRepository customerRepository;
    private final BikeModelRepository bikeModelRepository;
    private final PartCatalogItemRepository partRepository;
    private final ServicePackageRepository packageRepository;
    private final ServicePackageItemRepository packageItemRepository;
    private final JobLineItemRepository lineItemRepository;
    private final JobStatusEventRepository statusEventRepository;
    private final PartPriceAuditLogRepository auditLogRepository;
    private final ShopSettingsRepository settingsRepository;
    private final UserRepository userRepository;
    private final SimpMessagingTemplate messagingTemplate;
    private final String publicBaseUrl;

    public ServiceJobController(
            ServiceJobRepository jobRepository,
            VehicleRepository vehicleRepository,
            CustomerRepository customerRepository,
            BikeModelRepository bikeModelRepository,
            PartCatalogItemRepository partRepository,
            ServicePackageRepository packageRepository,
            ServicePackageItemRepository packageItemRepository,
            JobLineItemRepository lineItemRepository,
            JobStatusEventRepository statusEventRepository,
            PartPriceAuditLogRepository auditLogRepository,
            ShopSettingsRepository settingsRepository,
            UserRepository userRepository,
            SimpMessagingTemplate messagingTemplate,
            @Value("${app.public-base-url:http://localhost:5173}") String publicBaseUrl
    ) {
        this.jobRepository = jobRepository;
        this.vehicleRepository = vehicleRepository;
        this.customerRepository = customerRepository;
        this.bikeModelRepository = bikeModelRepository;
        this.partRepository = partRepository;
        this.packageRepository = packageRepository;
        this.packageItemRepository = packageItemRepository;
        this.lineItemRepository = lineItemRepository;
        this.statusEventRepository = statusEventRepository;
        this.auditLogRepository = auditLogRepository;
        this.settingsRepository = settingsRepository;
        this.userRepository = userRepository;
        this.messagingTemplate = messagingTemplate;
        this.publicBaseUrl = publicBaseUrl.replaceAll("/+$", "");
    }

    @GetMapping
    @Transactional(readOnly = true)
    public List<ServiceJobDto> list(Authentication authentication) {
        JwtTokenService.VerifiedPrincipal principal = requirePrincipal(authentication);
        List<ServiceJob> jobs = principal.role().isStaff()
                ? jobRepository.findAllByOrderByCreatedAtDesc()
                : jobRepository.findByCustomerIdOrderByCreatedAtDesc(principal.userId());
        return jobs.stream().map(this::toDto).toList();
    }

    @GetMapping("/summary")
    @Transactional(readOnly = true)
    public ShopSummaryDto summary(
            @RequestParam(defaultValue = "DAY") String range,
            Authentication authentication
    ) {
        requireAdmin(authentication);
        List<ServiceJob> allJobs = jobRepository.findAllByOrderByCreatedAtDesc();
        Instant now = Instant.now();
        LocalDate today = LocalDate.now(SHOP_ZONE);
        LocalDate rangeStart = switch (range.toUpperCase(Locale.ROOT)) {
            case "MONTH" -> today.minusDays(29);
            case "WEEK" -> today.minusDays(6);
            default -> today;
        };

        int inCustody = 0;
        int waiting = 0;
        int inProgress = 0;
        int waitingParts = 0;
        int ready = 0;
        int overdue = 0;
        int deliveredInRange = 0;
        BigDecimal collectedInRange = BigDecimal.ZERO;
        BigDecimal cashCollected = BigDecimal.ZERO;
        BigDecimal upiCollected = BigDecimal.ZERO;
        BigDecimal cardCollected = BigDecimal.ZERO;
        BigDecimal unpaidTotal = BigDecimal.ZERO;
        long totalTurnaroundMinutes = 0;
        int turnaroundSamples = 0;

        for (ServiceJob j : allJobs) {
            JobStatus st = j.getStatus();
            if (st.isInCustody()) {
                inCustody++;
                if (st == JobStatus.RECEIVED || st == JobStatus.PENDING || st == JobStatus.DIAGNOSING) waiting++;
                if (st == JobStatus.IN_PROGRESS) inProgress++;
                if (st == JobStatus.WAITING_PARTS) waitingParts++;
                if (st == JobStatus.READY) ready++;
                if (j.getPromisedAt() != null && j.getPromisedAt().isBefore(now)) overdue++;
                unpaidTotal = unpaidTotal.add(j.getTotalAmount().subtract(j.getPaidAmount()).max(BigDecimal.ZERO));
            } else if (st.isDone()) {
                Instant doneAt = j.getDeliveredAt() != null ? j.getDeliveredAt() : j.getUpdatedAt();
                LocalDate doneDate = doneAt.atZone(SHOP_ZONE).toLocalDate();
                if (!doneDate.isBefore(rangeStart)) {
                    deliveredInRange++;
                }
                if (j.getReceivedAt() != null && doneAt.isAfter(j.getReceivedAt())) {
                    totalTurnaroundMinutes += java.time.Duration.between(j.getReceivedAt(), doneAt).toMinutes();
                    turnaroundSamples++;
                }
                unpaidTotal = unpaidTotal.add(j.getTotalAmount().subtract(j.getPaidAmount()).max(BigDecimal.ZERO));
            }

            if (j.getPaidAmount().compareTo(BigDecimal.ZERO) > 0) {
                Instant paidTime = j.getPaidAt() != null ? j.getPaidAt() : j.getUpdatedAt();
                LocalDate paidDate = paidTime.atZone(SHOP_ZONE).toLocalDate();
                if (!paidDate.isBefore(rangeStart)) {
                    collectedInRange = collectedInRange.add(j.getPaidAmount());
                    if (j.getPaymentMethod() == PaymentMethod.CASH) cashCollected = cashCollected.add(j.getPaidAmount());
                    else if (j.getPaymentMethod() == PaymentMethod.UPI) upiCollected = upiCollected.add(j.getPaidAmount());
                    else if (j.getPaymentMethod() == PaymentMethod.CARD) cardCollected = cardCollected.add(j.getPaidAmount());
                }
            }
        }

        // Last 7 days Mon-Sun style bar chart
        List<DailyBarDto> dailyBars = new ArrayList<>();
        for (int i = 6; i >= 0; i--) {
            LocalDate day = today.minusDays(i);
            int count = 0;
            BigDecimal revenue = BigDecimal.ZERO;
            for (ServiceJob j : allJobs) {
                if (j.getStatus().isDone()) {
                    Instant doneAt = j.getDeliveredAt() != null ? j.getDeliveredAt() : j.getUpdatedAt();
                    if (doneAt.atZone(SHOP_ZONE).toLocalDate().equals(day)) {
                        count++;
                    }
                }
                if (j.getPaidAmount().compareTo(BigDecimal.ZERO) > 0) {
                    Instant paidAt = j.getPaidAt() != null ? j.getPaidAt() : j.getUpdatedAt();
                    if (paidAt.atZone(SHOP_ZONE).toLocalDate().equals(day)) {
                        revenue = revenue.add(j.getPaidAmount());
                    }
                }
            }
            DayOfWeek dow = day.getDayOfWeek();
            String label = dow.getDisplayName(TextStyle.SHORT, Locale.ENGLISH).substring(0, 1);
            dailyBars.add(new DailyBarDto(day.toString(), label, count, revenue));
        }

        long avgTurnaroundHours = turnaroundSamples == 0 ? 0 : Math.round((totalTurnaroundMinutes / 60.0) / turnaroundSamples);

        return new ShopSummaryDto(
                inCustody, waiting, inProgress, waitingParts, ready, overdue,
                deliveredInRange, collectedInRange, cashCollected, upiCollected,
                cardCollected, unpaidTotal, avgTurnaroundHours, dailyBars
        );
    }

    @PostMapping("/intake")
    @Transactional
    public ResponseEntity<ServiceJobDto> intake(
            @RequestBody IntakeRequest request,
            Authentication authentication
    ) {
        JwtTokenService.VerifiedPrincipal principal = requireStaff(authentication);
        if (isBlank(request.customerName()) || isBlank(request.customerPhone())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Customer name and WhatsApp phone are required.");
        }
        if (isBlank(request.make()) || isBlank(request.model()) || isBlank(request.plateNumber())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Bike make, model, and plate number are required.");
        }
        if (isBlank(request.title())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the complaint or service title.");
        }

        UserAccount actor = userRepository.findById(principal.userId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account not found."));

        String normalizedPhone = normalizePhone(request.customerPhone());
        Customer customer = customerRepository.findFirstByPhoneWhatsapp(normalizedPhone)
                .map(existing -> {
                    existing.setName(request.customerName().trim());
                    return customerRepository.save(existing);
                })
                .orElseGet(() -> {
                    Customer created = new Customer();
                    created.setName(request.customerName().trim());
                    created.setPhoneWhatsapp(normalizedPhone);
                    return customerRepository.save(created);
                });

        String cleanPlate = request.plateNumber().trim().toUpperCase(Locale.ROOT);
        String cleanMake = request.make().trim();
        String cleanModel = request.model().trim();

        // Auto-save custom bike models so they appear in the dropdown next time!
        BikeModel resolvedModel = null;
        if (request.bikeModelId() != null) {
            resolvedModel = bikeModelRepository.findById(request.bikeModelId()).orElse(null);
        }
        if (resolvedModel == null) {
            resolvedModel = bikeModelRepository.findByBrandIgnoreCaseOrderByModelNameAsc(cleanMake).stream()
                    .filter(m -> m.getModelName().equalsIgnoreCase(cleanModel))
                    .findFirst()
                    .orElseGet(() -> {
                        BikeModel createdModel = new BikeModel();
                        createdModel.setBrand(cleanMake);
                        createdModel.setModelName(cleanModel);
                        return bikeModelRepository.save(createdModel);
                    });
        }
        final BikeModel finalModel = resolvedModel;

        Vehicle vehicle = vehicleRepository.findFirstByPlateNumberIgnoreCase(cleanPlate)
                .map(existing -> {
                    existing.setCustomerRecord(customer);
                    existing.setBikeModel(finalModel);
                    existing.setMake(cleanMake);
                    existing.setModel(cleanModel);
                    if (request.modelYear() != null && request.modelYear() >= 1950) {
                        existing.setModelYear(request.modelYear());
                    }
                    if (request.mileageKm() != null && request.mileageKm() >= 0) {
                        existing.setMileageKm(request.mileageKm());
                    }
                    return vehicleRepository.save(existing);
                })
                .orElseGet(() -> {
                    Vehicle v = new Vehicle();
                    v.setOwner(actor);
                    v.setCustomerRecord(customer);
                    v.setBikeModel(finalModel);
                    v.setMake(cleanMake);
                    v.setModel(cleanModel);
                    v.setModelYear(request.modelYear() != null && request.modelYear() >= 1950 ? request.modelYear() : 2024);
                    v.setPlateNumber(cleanPlate);
                    v.setMileageKm(request.mileageKm() != null ? Math.max(0, request.mileageKm()) : 0);
                    return vehicleRepository.save(v);
                });

        ServiceJob job = new ServiceJob();
        job.setJobCode(generateJobCode());
        job.setTrackingToken(generateTrackingToken());
        job.setCustomer(actor);
        job.setCustomerRecord(customer);
        job.setVehicle(vehicle);
        job.setAssignedMechanic(actor);
        job.setAssignedMechanicLabel(isBlank(request.assignedMechanicLabel()) ? "J. Vigin (Owner)" : request.assignedMechanicLabel().trim());
        job.setTitle(request.title().trim());
        job.setDescription(isBlank(request.description()) ? null : request.description().trim());
        job.setStatus(JobStatus.RECEIVED);
        job.setJobType(request.jobType() != null ? request.jobType() : JobType.QUICK_SERVICE);
        job.setPriority(request.priority() != null ? request.priority() : JobPriority.NORMAL);
        if (request.estimatedCost() != null && request.estimatedCost().compareTo(BigDecimal.ZERO) >= 0) {
            job.setEstimatedCost(request.estimatedCost());
        }
        job.setPromisedAt(request.promisedAt());
        job.setReceivedAt(Instant.now());

        ServiceJob saved = jobRepository.save(job);
        recordStatusEvent(saved, JobStatus.RECEIVED, "Bike checked in at Moto Planet", actor);

        boolean addedLineItems = false;

        // Optionally apply a selected service package atomically at intake
        if (request.packageId() != null && packageRepository.existsById(request.packageId())) {
            List<ServicePackageItem> pkgItems = packageItemRepository.findByServicePackageId(request.packageId());
            for (ServicePackageItem pi : pkgItems) {
                JobLineItem line = new JobLineItem();
                line.setJob(saved);
                line.setPartItem(pi.getPartItem());
                line.setItemType(pi.getItemType());
                line.setLabelSnapshot(pi.getLabel());
                BigDecimal price = pi.getPartItem() != null ? pi.getPartItem().getDefaultPrice() : pi.getUnitPrice();
                line.setUnitPriceSnapshot(price);
                line.setQuantity(Math.max(1, pi.getQuantity()));
                line.recalculateTotal();
                lineItemRepository.save(line);
                addedLineItems = true;
            }
        }

        // Optionally attach known necessary parts right at intake
        if (request.initialParts() != null && !request.initialParts().isEmpty()) {
            for (IntakePartRequest pr : request.initialParts()) {
                if (pr == null || pr.partItemId() == null) continue;
                PartCatalogItem part = partRepository.findById(pr.partItemId()).orElse(null);
                if (part == null) continue;
                JobLineItem line = new JobLineItem();
                line.setJob(saved);
                line.setPartItem(part);
                line.setItemType(LineItemType.PART);
                line.setLabelSnapshot(part.getName());
                line.setUnitPriceSnapshot(part.getDefaultPrice());
                line.setQuantity(Math.max(1, pr.quantity() == null ? 1 : pr.quantity()));
                line.recalculateTotal();
                lineItemRepository.save(line);
                addedLineItems = true;
            }
        }

        if (addedLineItems) {
            recalculateJobTotals(saved);
            saved = jobRepository.save(saved);
        }

        ServiceJobDto dto = toDto(saved);
        publishJobUpdate(dto);
        return ResponseEntity.status(HttpStatus.CREATED).body(dto);
    }

    @PostMapping
    @Transactional
    public ResponseEntity<ServiceJobDto> create(
            @RequestBody CreateJobRequest request,
            Authentication authentication
    ) {
        JwtTokenService.VerifiedPrincipal principal = requirePrincipal(authentication);
        if (request.title() == null || request.title().trim().length() < 3) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a brief service title (min 3 characters).");
        }
        UserAccount customer = userRepository.findById(principal.userId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account not found."));

        Vehicle vehicle = null;
        if (request.vehicleId() != null) {
            vehicle = vehicleRepository.findById(request.vehicleId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Selected vehicle not found."));
            if (!principal.role().isStaff() && !vehicle.getOwner().getId().equals(principal.userId())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Selected vehicle does not belong to you.");
            }
        }

        ServiceJob job = new ServiceJob();
        job.setJobCode(generateJobCode());
        job.setTrackingToken(generateTrackingToken());
        job.setCustomer(customer);
        job.setVehicle(vehicle);
        if (vehicle != null && vehicle.getCustomerRecord() != null) {
            job.setCustomerRecord(vehicle.getCustomerRecord());
        }
        job.setTitle(request.title().trim());
        job.setDescription(isBlank(request.description()) ? null : request.description().trim());
        job.setStatus(JobStatus.PENDING);
        job.setJobType(request.jobType() != null ? request.jobType() : JobType.QUICK_SERVICE);
        job.setPriority(request.priority() != null ? request.priority() : JobPriority.NORMAL);
        job.setEstimatedCost(request.estimatedCost());
        job.setScheduledFor(request.scheduledFor());
        job.setReceivedAt(Instant.now());

        ServiceJob saved = jobRepository.save(job);
        recordStatusEvent(saved, JobStatus.PENDING, "Service request created", customer);
        ServiceJobDto dto = toDto(saved);
        publishJobUpdate(dto);
        return ResponseEntity.status(HttpStatus.CREATED).body(dto);
    }

    @PatchMapping("/{id}/status")
    @Transactional
    public ServiceJobDto updateStatus(
            @PathVariable UUID id,
            @RequestBody UpdateStatusRequest request,
            Authentication authentication
    ) {
        JwtTokenService.VerifiedPrincipal principal = requirePrincipal(authentication);
        if (request.status() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Status is required.");
        }

        ServiceJob job = jobRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Service job not found."));

        boolean isOwner = job.getCustomer().getId().equals(principal.userId());
        if (!principal.role().isStaff()) {
            if (!isOwner || request.status() != JobStatus.CANCELLED) {
                throw new ResponseStatusException(
                        HttpStatus.FORBIDDEN,
                        "Only shop staff can advance job status. Customers may cancel their own jobs."
                );
            }
        } else {
            if (principal.role() == UserRole.ADMIN) {
                if (request.assignedMechanicLabel() != null && !request.assignedMechanicLabel().isBlank()) {
                    job.setAssignedMechanicLabel(request.assignedMechanicLabel().trim());
                }
                if (request.estimatedCost() != null) {
                    job.setEstimatedCost(request.estimatedCost());
                }
            }
            if (request.promisedAt() != null) {
                job.setPromisedAt(request.promisedAt());
            }
        }

        job.setStatus(request.status());
        if (request.status().isDone() && job.getDeliveredAt() == null) {
            job.setDeliveredAt(Instant.now());
        }

        UserAccount actor = userRepository.findById(principal.userId()).orElse(null);
        ServiceJob saved = jobRepository.save(job);
        recordStatusEvent(saved, request.status(), request.note(), actor);

        ServiceJobDto dto = toDto(saved);
        publishJobUpdate(dto);
        return dto;
    }

    @PostMapping("/{id}/items")
    @Transactional
    public ServiceJobDto addLineItem(
            @PathVariable UUID id,
            @RequestBody AddLineItemRequest request,
            Authentication authentication
    ) {
        JwtTokenService.VerifiedPrincipal principal = requireAdmin(authentication);
        ServiceJob job = jobRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Service job not found."));
        if (isBlank(request.label()) || request.unitPrice() == null || request.unitPrice().compareTo(BigDecimal.ZERO) < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Label and valid price are required.");
        }

        int qty = Math.max(1, request.quantity() == null ? 1 : request.quantity());
        LineItemType itemType = request.itemType() != null ? request.itemType() : LineItemType.PART;
        PartCatalogItem part = null;
        if (request.partItemId() != null) {
            part = partRepository.findById(request.partItemId()).orElse(null);
        }

        // Inline price edit audit trail + optional master catalog update toggle!
        if (part != null && part.getDefaultPrice().compareTo(request.unitPrice()) != 0) {
            BigDecimal oldPrice = part.getDefaultPrice();
            boolean updateCatalog = Boolean.TRUE.equals(request.updateCatalogRate());
            if (updateCatalog && principal.role() != UserRole.ADMIN) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the owner can update master catalog prices.");
            }
            if (updateCatalog) {
                part.setDefaultPrice(request.unitPrice());
                partRepository.save(part);
            }
            UserAccount actor = userRepository.findById(principal.userId()).orElse(null);
            PartPriceAuditLog audit = new PartPriceAuditLog();
            audit.setPartItem(part);
            audit.setJob(job);
            audit.setPartLabel(part.getName());
            audit.setOldPrice(oldPrice);
            audit.setNewPrice(request.unitPrice());
            audit.setUpdatedCatalog(updateCatalog);
            audit.setChangedBy(actor);
            audit.setChangedByName(actor != null ? actor.getDisplayName() : principal.displayName());
            auditLogRepository.save(audit);
        }

        JobLineItem item = new JobLineItem();
        item.setJob(job);
        item.setPartItem(part);
        item.setItemType(itemType);
        item.setLabelSnapshot(request.label().trim());
        item.setUnitPriceSnapshot(request.unitPrice());
        item.setQuantity(qty);
        item.recalculateTotal();
        lineItemRepository.save(item);

        recalculateJobTotals(job);
        ServiceJobDto dto = toDto(jobRepository.save(job));
        publishJobUpdate(dto);
        return dto;
    }

    @PostMapping("/{id}/packages/{packageId}")
    @Transactional
    public ServiceJobDto applyPackage(
            @PathVariable UUID id,
            @PathVariable UUID packageId,
            Authentication authentication
    ) {
        requireAdmin(authentication);
        ServiceJob job = jobRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Service job not found."));
        if (!packageRepository.existsById(packageId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Service package not found.");
        }

        List<ServicePackageItem> pkgItems = packageItemRepository.findByServicePackageId(packageId);
        for (ServicePackageItem pi : pkgItems) {
            JobLineItem line = new JobLineItem();
            line.setJob(job);
            line.setPartItem(pi.getPartItem());
            line.setItemType(pi.getItemType());
            line.setLabelSnapshot(pi.getLabel());
            // Use live master catalog price if linked, otherwise package default
            BigDecimal price = pi.getPartItem() != null ? pi.getPartItem().getDefaultPrice() : pi.getUnitPrice();
            line.setUnitPriceSnapshot(price);
            line.setQuantity(Math.max(1, pi.getQuantity()));
            line.recalculateTotal();
            lineItemRepository.save(line);
        }

        recalculateJobTotals(job);
        ServiceJobDto dto = toDto(jobRepository.save(job));
        publishJobUpdate(dto);
        return dto;
    }

    @DeleteMapping("/{id}/items/{itemId}")
    @Transactional
    public ServiceJobDto removeLineItem(
            @PathVariable UUID id,
            @PathVariable UUID itemId,
            Authentication authentication
    ) {
        requireAdmin(authentication);
        ServiceJob job = jobRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Service job not found."));
        JobLineItem item = lineItemRepository.findById(itemId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Line item not found."));
        if (!item.getJob().getId().equals(id)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Item does not belong to this job.");
        }
        lineItemRepository.delete(item);
        recalculateJobTotals(job);
        ServiceJobDto dto = toDto(jobRepository.save(job));
        publishJobUpdate(dto);
        return dto;
    }

    @PatchMapping("/{id}/discount")
    @Transactional
    public ServiceJobDto updateDiscount(
            @PathVariable UUID id,
            @RequestBody UpdateDiscountRequest request,
            Authentication authentication
    ) {
        requireAdmin(authentication);
        ServiceJob job = jobRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Service job not found."));
        BigDecimal disc = request.discountAmount() == null ? BigDecimal.ZERO : request.discountAmount();
        if (disc.compareTo(BigDecimal.ZERO) < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Discount cannot be negative.");
        }
        job.setDiscountAmount(disc.setScale(2, RoundingMode.HALF_UP));
        recalculateJobTotals(job);
        ServiceJobDto dto = toDto(jobRepository.save(job));
        publishJobUpdate(dto);
        return dto;
    }

    @PatchMapping("/{id}/payment")
    @Transactional
    public ServiceJobDto updatePayment(
            @PathVariable UUID id,
            @RequestBody UpdatePaymentRequest request,
            Authentication authentication
    ) {
        requireAdmin(authentication);
        ServiceJob job = jobRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Service job not found."));

        if (request.paymentStatus() != null) {
            job.setPaymentStatus(request.paymentStatus());
        }
        if (request.paymentMethod() != null) {
            job.setPaymentMethod(request.paymentMethod());
        }
        if (request.paidAmount() != null) {
            job.setPaidAmount(request.paidAmount().max(BigDecimal.ZERO));
        } else if (request.paymentStatus() == PaymentStatus.PAID) {
            job.setPaidAmount(job.getTotalAmount());
        } else if (request.paymentStatus() == PaymentStatus.UNPAID) {
            job.setPaidAmount(BigDecimal.ZERO);
        }
        if (job.getPaidAmount().compareTo(BigDecimal.ZERO) > 0 && job.getPaidAt() == null) {
            job.setPaidAt(Instant.now());
        }

        ServiceJobDto dto = toDto(jobRepository.save(job));
        publishJobUpdate(dto);
        return dto;
    }

    @GetMapping("/{id}/whatsapp-link")
    @Transactional
    public WhatsappLinkDto buildWhatsappLink(@PathVariable UUID id, Authentication authentication) {
        requireStaff(authentication);
        ServiceJob job = jobRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Service job not found."));
        ShopSettings s = settingsRepository.findById(1).orElse(null);

        String customerPhone = job.getCustomerRecord() == null ? "" : job.getCustomerRecord().getPhoneWhatsapp();
        String customerName = job.getCustomerRecord() == null ? "Rider" : job.getCustomerRecord().getName();
        String bikeLabel = job.getVehicle() == null
                ? "your bike"
                : job.getVehicle().getMake() + " " + job.getVehicle().getModel() + " (" + job.getVehicle().getPlateNumber() + ")";
        String trackUrl = job.getTrackingToken() == null
                ? publicBaseUrl
                : publicBaseUrl + "/track/" + job.getTrackingToken();
        String statusLabel = job.getStatus().name().replace('_', ' ');
        boolean useTamil = s != null && s.isTamilWhatsapp();
        String currency = s == null ? "₹" : s.getCurrencySymbol();

        StringBuilder msg = new StringBuilder();
        if (useTamil) {
            msg.append("வணக்கம் ").append(customerName).append(",\n");
            msg.append("மோட்டோ பிளானட் - Work & Service (Marthandam)\n\n");
            msg.append("Bike: ").append(bikeLabel).append("\n");
            msg.append("Job ID: ").append(job.getJobCode()).append("\n");
            msg.append("நிலை (Status): ").append(statusLabel).append("\n");
        } else {
            msg.append("Hi ").append(customerName).append(",\n");
            msg.append("Moto Planet - Work & Service, Marthandam\n\n");
            msg.append("Bike: ").append(bikeLabel).append("\n");
            msg.append("Job ID: ").append(job.getJobCode()).append("\n");
            msg.append("Status: ").append(statusLabel).append("\n");
        }

        if (job.getDiscountAmount() != null && job.getDiscountAmount().compareTo(BigDecimal.ZERO) > 0) {
            String discLabel = useTamil ? "தள்ளுபடி (Discount): -" : "Discount: -";
            msg.append(discLabel).append(currency).append(job.getDiscountAmount().setScale(0, RoundingMode.HALF_UP)).append("\n");
        }
        if (job.getTotalAmount().compareTo(BigDecimal.ZERO) > 0) {
            String label = job.getStatus().isDone() ? "Bill Total: " : "Current Total: ";
            msg.append(label).append(currency).append(job.getTotalAmount().setScale(0, RoundingMode.HALF_UP)).append("\n");
        }
        if (job.getEstimatedCost() != null && job.getEstimatedCost().compareTo(BigDecimal.ZERO) > 0 && !job.getStatus().isDone()) {
            String estLabel = useTamil ? "தோராய செலவு (Est. Cost): " : "Est. Cost (Approx): ";
            msg.append(estLabel).append(currency).append(job.getEstimatedCost().setScale(0, RoundingMode.HALF_UP)).append("\n");
        }
        msg.append("\nTrack live status:\n").append(trackUrl);

        String digits = customerPhone.replaceAll("\\D", "");
        if (digits.length() == 10) {
            digits = "91" + digits;
        }
        String encoded = URLEncoder.encode(msg.toString(), StandardCharsets.UTF_8).replace("+", "%20");
        String url = "https://wa.me/" + digits + "?text=" + encoded;

        job.setLastWhatsappSentAt(Instant.now());
        jobRepository.save(job);
        return new WhatsappLinkDto(url, msg.toString(), trackUrl);
    }

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Void> delete(@PathVariable UUID id, Authentication authentication) {
        requireAdmin(authentication);
        ServiceJob job = jobRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Service job not found."));
        jobRepository.delete(job);
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<AuthDtos.ErrorResponse> handleStatusException(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(new AuthDtos.ErrorResponse(ex.getReason() != null ? ex.getReason() : "Request failed."));
    }

    private void recalculateJobTotals(ServiceJob job) {
        List<JobLineItem> items = lineItemRepository.findByJobIdOrderByCreatedAtAsc(job.getId());
        BigDecimal subtotal = items.stream()
                .map(JobLineItem::getLineTotal)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal rawDiscount = job.getDiscountAmount() == null ? BigDecimal.ZERO : job.getDiscountAmount().max(BigDecimal.ZERO);
        BigDecimal discount = rawDiscount.min(subtotal).setScale(2, RoundingMode.HALF_UP);
        job.setDiscountAmount(discount);

        BigDecimal taxable = subtotal.subtract(discount).max(BigDecimal.ZERO);
        ShopSettings settings = settingsRepository.findById(1).orElse(null);
        BigDecimal gst = BigDecimal.ZERO;
        if (settings != null && settings.isGstEnabled() && settings.getGstPercent() != null) {
            gst = taxable.multiply(settings.getGstPercent())
                    .divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        }
        job.setGstAmount(gst);
        job.setTotalAmount(taxable.add(gst));
    }

    private void recordStatusEvent(ServiceJob job, JobStatus status, String note, UserAccount actor) {
        JobStatusEvent ev = new JobStatusEvent();
        ev.setJob(job);
        ev.setStatus(status);
        ev.setNote(isBlank(note) ? null : note.trim());
        ev.setChangedBy(actor);
        statusEventRepository.save(ev);
    }

    private void publishJobUpdate(ServiceJobDto dto) {
        messagingTemplate.convertAndSend("/topic/jobs", dto);
        messagingTemplate.convertAndSend("/topic/user." + dto.customerId() + ".jobs", dto);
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

    private ServiceJobDto toDto(ServiceJob j) {
        List<LineItemDto> items = lineItemRepository.findByJobIdOrderByCreatedAtAsc(j.getId()).stream()
                .map(LineItemDto::from)
                .toList();
        String vehicleLabel = j.getVehicle() == null
                ? null
                : j.getVehicle().getMake() + " " + j.getVehicle().getModel();
        String plate = j.getVehicle() == null ? null : j.getVehicle().getPlateNumber();
        String brand = j.getVehicle() == null ? null : j.getVehicle().getMake();
        String customerName = j.getCustomerRecord() != null
                ? j.getCustomerRecord().getName()
                : j.getCustomer().getDisplayName();
        String customerPhone = j.getCustomerRecord() == null ? null : j.getCustomerRecord().getPhoneWhatsapp();
        String trackingUrl = j.getTrackingToken() == null ? null : publicBaseUrl + "/track/" + j.getTrackingToken();

        return new ServiceJobDto(
                j.getId(), j.getJobCode(), j.getTrackingToken(), trackingUrl,
                j.getCustomer().getId(), customerName, customerPhone,
                j.getVehicle() == null ? null : j.getVehicle().getId(),
                vehicleLabel, brand, plate,
                j.getAssignedMechanicLabel() != null
                        ? j.getAssignedMechanicLabel()
                        : (j.getAssignedMechanic() == null ? null : j.getAssignedMechanic().getDisplayName()),
                j.getTitle(), j.getDescription(), j.getStatus(), j.getJobType(), j.getPriority(),
                j.getEstimatedCost(), j.getDiscountAmount(), j.getGstAmount(), j.getTotalAmount(),
                j.getPaymentStatus(), j.getPaymentMethod(), j.getPaidAmount(),
                j.getReceivedAt(), j.getPromisedAt(), j.getDeliveredAt(), j.getLastWhatsappSentAt(),
                j.getCreatedAt(), j.getUpdatedAt(), items
        );
    }

    private String generateJobCode() {
        return "MP-" + ThreadLocalRandom.current().nextInt(1000, 9999);
    }

    private String generateTrackingToken() {
        byte[] bytes = new byte[8];
        SECURE_RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private String normalizePhone(String raw) {
        String digits = raw.replaceAll("\\D", "");
        if (digits.length() == 10) return "+91" + digits;
        if (digits.startsWith("91") && digits.length() == 12) return "+" + digits;
        return raw.trim();
    }

    private boolean isBlank(String value) { return value == null || value.trim().isEmpty(); }

    public record IntakePartRequest(UUID partItemId, Integer quantity) {}

    public record IntakeRequest(
            String customerName,
            String customerPhone,
            String make,
            String model,
            Integer modelYear,
            String plateNumber,
            Integer mileageKm,
            UUID bikeModelId,
            String title,
            String description,
            JobType jobType,
            JobPriority priority,
            String assignedMechanicLabel,
            Instant promisedAt,
            UUID packageId,
            BigDecimal estimatedCost,
            List<IntakePartRequest> initialParts
    ) {}

    public record CreateJobRequest(
            UUID vehicleId,
            String title,
            String description,
            JobType jobType,
            JobPriority priority,
            BigDecimal estimatedCost,
            Instant scheduledFor
    ) {}

    public record UpdateStatusRequest(
            JobStatus status,
            String note,
            BigDecimal estimatedCost,
            String assignedMechanicLabel,
            Instant promisedAt
    ) {}

    public record AddLineItemRequest(
            UUID partItemId,
            LineItemType itemType,
            String label,
            BigDecimal unitPrice,
            Integer quantity,
            Boolean updateCatalogRate
    ) {}

    public record UpdateDiscountRequest(BigDecimal discountAmount) {}

    public record UpdatePaymentRequest(
            PaymentStatus paymentStatus,
            PaymentMethod paymentMethod,
            BigDecimal paidAmount
    ) {}

    public record LineItemDto(
            UUID id,
            UUID partItemId,
            LineItemType itemType,
            String label,
            BigDecimal unitPrice,
            int quantity,
            BigDecimal lineTotal
    ) {
        static LineItemDto from(JobLineItem i) {
            return new LineItemDto(
                    i.getId(),
                    i.getPartItem() == null ? null : i.getPartItem().getId(),
                    i.getItemType(),
                    i.getLabelSnapshot(),
                    i.getUnitPriceSnapshot(),
                    i.getQuantity(),
                    i.getLineTotal()
            );
        }
    }

    public record ServiceJobDto(
            UUID id,
            String jobCode,
            String trackingToken,
            String trackingUrl,
            UUID customerId,
            String customerName,
            String customerPhone,
            UUID vehicleId,
            String vehicleLabel,
            String vehicleBrand,
            String plateNumber,
            String assignedMechanicName,
            String title,
            String description,
            JobStatus status,
            JobType jobType,
            JobPriority priority,
            BigDecimal estimatedCost,
            BigDecimal discountAmount,
            BigDecimal gstAmount,
            BigDecimal totalAmount,
            PaymentStatus paymentStatus,
            PaymentMethod paymentMethod,
            BigDecimal paidAmount,
            Instant receivedAt,
            Instant promisedAt,
            Instant deliveredAt,
            Instant lastWhatsappSentAt,
            Instant createdAt,
            Instant updatedAt,
            List<LineItemDto> items
    ) {}

    public record DailyBarDto(String date, String label, int deliveredCount, BigDecimal collectedAmount) {}

    public record ShopSummaryDto(
            int inCustody,
            int waiting,
            int inProgress,
            int waitingParts,
            int ready,
            int overdue,
            int deliveredInRange,
            BigDecimal collectedInRange,
            BigDecimal cashCollected,
            BigDecimal upiCollected,
            BigDecimal cardCollected,
            BigDecimal unpaidTotal,
            long avgTurnaroundHours,
            List<DailyBarDto> dailyBars
    ) {}

    public record WhatsappLinkDto(String url, String message, String trackingUrl) {}
}

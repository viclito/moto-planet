package com.motoplanet.shop;

import com.motoplanet.auth.AuthDtos;
import jakarta.servlet.http.HttpServletRequest;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/public/requests")
public class PublicRequestController {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final long IP_WINDOW_MS = 15 * 60 * 1000L;
    private static final int IP_MAX_REQUESTS = 5;

    private final Map<String, List<Long>> ipBuckets = new ConcurrentHashMap<>();
    private final Map<String, List<Long>> checkBuckets = new ConcurrentHashMap<>();
    private final ServiceRequestRepository requestRepository;
    private final ServicePackageRepository packageRepository;
    private final CustomerRepository customerRepository;
    private final VehicleRepository vehicleRepository;
    private final ServiceJobRepository jobRepository;
    private final String publicBaseUrl;

    public PublicRequestController(
            ServiceRequestRepository requestRepository,
            ServicePackageRepository packageRepository,
            CustomerRepository customerRepository,
            VehicleRepository vehicleRepository,
            ServiceJobRepository jobRepository,
            @Value("${app.public-base-url:http://localhost:5174}") String publicBaseUrl
    ) {
        this.requestRepository = requestRepository;
        this.packageRepository = packageRepository;
        this.customerRepository = customerRepository;
        this.vehicleRepository = vehicleRepository;
        this.jobRepository = jobRepository;
        this.publicBaseUrl = publicBaseUrl.replaceAll("/+$", "");
    }

    @PostMapping("/check-customer")
    @Transactional(readOnly = true)
    public CustomerCheckResponse checkCustomer(
            @RequestBody(required = false) CustomerCheckRequest body,
            HttpServletRequest httpReq
    ) {
        String forwarded = httpReq.getHeader("X-Forwarded-For");
        String ip = (forwarded != null && !forwarded.isBlank()) ? forwarded.split(",")[0].trim() : httpReq.getRemoteAddr();
        checkLookupRateLimit(ip == null || ip.isBlank() ? "local" : ip);

        String rawPhone = body == null || body.phone() == null ? "" : body.phone();
        String rawPlate = body == null || body.plateNumber() == null ? "" : body.plateNumber();
        String phoneDigits = rawPhone.replaceAll("\\D", "");
        String normalizedPhone = phoneDigits.length() >= 10 ? normalizePhone(rawPhone) : null;
        String plateKey = normalizePlateKey(rawPlate);
        String validPlate = plateKey.length() >= 6 ? plateKey : null;

        if (normalizedPhone == null && validPlate == null) {
            return new CustomerCheckResponse(false, null, 0, null);
        }

        Customer phoneCust = null;
        if (normalizedPhone != null) {
            String last10 = phoneDigits.substring(phoneDigits.length() - 10);
            phoneCust = customerRepository.findFirstByPhoneWhatsapp(normalizedPhone).orElse(null);
            if (phoneCust == null) {
                phoneCust = customerRepository.findAllByOrderByUpdatedAtDesc().stream()
                        .filter(c -> {
                            String d = c.getPhoneWhatsapp() == null ? "" : c.getPhoneWhatsapp().replaceAll("\\D", "");
                            return d.length() >= 10 && d.endsWith(last10);
                        })
                        .findFirst()
                        .orElse(null);
            }
        }

        Vehicle plateVehicle = null;
        if (validPlate != null) {
            plateVehicle = vehicleRepository.findAllByOrderByCreatedAtDesc().stream()
                    .filter(v -> normalizePlateKey(v.getPlateNumber()).equals(validPlate))
                    .findFirst()
                    .orElse(null);
        }

        if (phoneCust == null && plateVehicle == null) {
            return new CustomerCheckResponse(false, null, 0, null);
        }

        java.util.Set<UUID> custIds = new java.util.HashSet<>();
        if (phoneCust != null) custIds.add(phoneCust.getId());
        if (plateVehicle != null && plateVehicle.getCustomerRecord() != null) {
            custIds.add(plateVehicle.getCustomerRecord().getId());
        }
        final UUID vehId = plateVehicle == null ? null : plateVehicle.getId();
        long visitCount = jobRepository.findAllByOrderByCreatedAtDesc().stream()
                .filter(j -> (j.getCustomerRecord() != null && custIds.contains(j.getCustomerRecord().getId()))
                        || (vehId != null && j.getVehicle() != null && vehId.equals(j.getVehicle().getId())))
                .count();

        String matchedBy = (phoneCust != null && plateVehicle != null)
                ? "BOTH"
                : phoneCust != null ? "PHONE" : "PLATE";
        MatchedBikeDto bike = plateVehicle == null
                ? null
                : new MatchedBikeDto(plateVehicle.getMake(), plateVehicle.getModel());
        return new CustomerCheckResponse(true, matchedBy, visitCount, bike);
    }

    @PostMapping
    @Transactional
    public ResponseEntity<CreateBookingResponse> submit(
            @RequestBody CreateBookingRequest body,
            HttpServletRequest httpReq
    ) {
        // Honeypot spam trap
        if (body.website() != null && !body.website().trim().isEmpty()) {
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(new CreateBookingResponse("BK-0000", "received", publicBaseUrl + "/track", ServiceRequestStatus.NEW, null, null));
        }

        String forwarded = httpReq.getHeader("X-Forwarded-For");
        String ip = (forwarded != null && !forwarded.isBlank()) ? forwarded.split(",")[0].trim() : httpReq.getRemoteAddr();
        checkIpRateLimit(ip == null || ip.isBlank() ? "local" : ip);

        if (isBlank(body.customerName()) || isBlank(body.customerPhone())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Please enter your name and WhatsApp number.");
        }
        String digits = body.customerPhone().replaceAll("\\D", "");
        if (digits.length() < 10) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid 10-digit WhatsApp mobile number.");
        }
        if (isBlank(body.make()) || isBlank(body.model())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Please enter your bike brand and model.");
        }
        String complaints = body.complaints() == null ? "" : body.complaints().trim();
        if (complaints.length() < 3) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Please describe the service needed or complaint.");
        }
        if (body.expectedArrivalAt() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Please pick your expected arrival date.");
        }

        String normalizedPhone = normalizePhone(body.customerPhone());
        long activeCount = requestRepository.countByCustomerPhoneAndStatusInAndCreatedAtAfter(
                normalizedPhone,
                List.of(ServiceRequestStatus.NEW, ServiceRequestStatus.ACCEPTED),
                Instant.now().minus(24, ChronoUnit.HOURS)
        );
        if (activeCount >= 3) {
            throw new ResponseStatusException(
                    HttpStatus.TOO_MANY_REQUESTS,
                    "You already have 3 active bookings. Call or WhatsApp the shop for changes."
            );
        }

        ServicePackage pkg = null;
        if (body.packageId() != null) {
            pkg = packageRepository.findById(body.packageId()).orElse(null);
        }

        ServiceRequest sr = new ServiceRequest();
        sr.setRequestCode("BK-" + ThreadLocalRandom.current().nextInt(1000, 9999));
        sr.setTrackingToken(generateTrackingToken());
        sr.setCustomerName(trimCap(body.customerName(), 120));
        sr.setCustomerPhone(normalizedPhone);
        sr.setMake(trimCap(body.make(), 60));
        sr.setModel(trimCap(body.model(), 80));
        sr.setPlateNumber(isBlank(body.plateNumber()) ? null : trimCap(body.plateNumber().toUpperCase(), 32));
        sr.setComplaints(trimCap(complaints, 1200));
        sr.setServicePackage(pkg);
        sr.setExpectedArrivalAt(body.expectedArrivalAt());
        sr.setArrivalSlot(isBlank(body.arrivalSlot()) ? null : trimCap(body.arrivalSlot(), 40));
        sr.setStatus(ServiceRequestStatus.NEW);

        ServiceRequest saved = requestRepository.save(sr);
        return ResponseEntity.status(HttpStatus.CREATED).body(new CreateBookingResponse(
                saved.getRequestCode(),
                saved.getTrackingToken(),
                publicBaseUrl + "/track/" + saved.getTrackingToken(),
                saved.getStatus(),
                saved.getExpectedArrivalAt(),
                saved.getArrivalSlot()
        ));
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<AuthDtos.ErrorResponse> handleStatus(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(new AuthDtos.ErrorResponse(ex.getReason() != null ? ex.getReason() : "Request failed."));
    }

    private void checkIpRateLimit(String ip) {
        long now = System.currentTimeMillis();
        ipBuckets.compute(ip, (k, list) -> {
            List<Long> kept = new ArrayList<>();
            if (list != null) {
                for (Long ts : list) {
                    if (now - ts < IP_WINDOW_MS) kept.add(ts);
                }
            }
            if (kept.size() >= IP_MAX_REQUESTS) {
                throw new ResponseStatusException(
                        HttpStatus.TOO_MANY_REQUESTS,
                        "Too many booking requests from this network. Please try again in a few minutes."
                );
            }
            kept.add(now);
            return kept;
        });
    }

    private void checkLookupRateLimit(String ip) {
        long now = System.currentTimeMillis();
        checkBuckets.compute(ip, (k, list) -> {
            List<Long> kept = new ArrayList<>();
            if (list != null) {
                for (Long ts : list) {
                    if (now - ts < IP_WINDOW_MS) kept.add(ts);
                }
            }
            if (kept.size() >= 40) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many lookups. Please try again shortly.");
            }
            kept.add(now);
            return kept;
        });
    }

    private String normalizePlateKey(String raw) {
        return raw == null ? "" : raw.replaceAll("[^a-zA-Z0-9]", "").toUpperCase(java.util.Locale.ROOT);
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

    private boolean isBlank(String s) { return s == null || s.trim().isEmpty(); }
    private String trimCap(String s, int max) {
        String clean = s.trim();
        return clean.length() > max ? clean.substring(0, max) : clean;
    }

    public record CreateBookingRequest(
            String customerName,
            String customerPhone,
            String make,
            String model,
            String plateNumber,
            String complaints,
            UUID packageId,
            Instant expectedArrivalAt,
            String arrivalSlot,
            String website
    ) {}

    public record CustomerCheckRequest(String phone, String plateNumber) {}
    public record MatchedBikeDto(String make, String model) {}
    public record CustomerCheckResponse(boolean returningCustomer, String matchedBy, long visitCount, MatchedBikeDto matchedBike) {}

    public record CreateBookingResponse(
            String requestCode,
            String trackingToken,
            String trackingUrl,
            ServiceRequestStatus status,
            Instant expectedArrivalAt,
            String arrivalSlot
    ) {}
}

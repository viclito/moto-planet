package com.motoplanet.shop;

import com.motoplanet.auth.AuthDtos;
import com.motoplanet.auth.JwtTokenService;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/customers")
public class CustomerController {

    private final CustomerRepository customerRepository;
    private final VehicleRepository vehicleRepository;
    private final ServiceJobRepository jobRepository;

    public CustomerController(
            CustomerRepository customerRepository,
            VehicleRepository vehicleRepository,
            ServiceJobRepository jobRepository
    ) {
        this.customerRepository = customerRepository;
        this.vehicleRepository = vehicleRepository;
        this.jobRepository = jobRepository;
    }

    @GetMapping("/lookup")
    @Transactional(readOnly = true)
    public LookupResponse lookup(@RequestParam String q, Authentication auth) {
        requireStaff(auth);
        String query = q == null ? "" : q.trim();
        if (query.length() < 2) {
            return new LookupResponse(List.of(), List.of());
        }

        List<Vehicle> matchedVehicles = vehicleRepository.findByPlateNumberContainingIgnoreCaseOrderByUpdatedAtDesc(query);
        List<VehicleLookupDto> vehicles = matchedVehicles.stream().limit(10).map(v -> {
            Customer c = v.getCustomerRecord();
            List<HistoryRow> history = jobRepository.findByVehicleIdOrderByCreatedAtDesc(v.getId()).stream()
                    .limit(5)
                    .map(j -> new HistoryRow(j.getJobCode(), j.getTitle(), j.getStatus(), j.getTotalAmount(), j.getCreatedAt()))
                    .toList();
            return new VehicleLookupDto(
                    v.getId(),
                    v.getMake(),
                    v.getModel(),
                    v.getModelYear(),
                    v.getPlateNumber(),
                    v.getMileageKm(),
                    c == null ? null : c.getId(),
                    c == null ? null : c.getName(),
                    c == null ? null : c.getPhoneWhatsapp(),
                    history
            );
        }).toList();

        List<CustomerLookupDto> customers = customerRepository
                .findByPhoneWhatsappContainingOrNameContainingIgnoreCaseOrderByUpdatedAtDesc(query, query)
                .stream()
                .limit(10)
                .map(c -> {
                    List<String> plates = vehicleRepository.findByCustomerRecordIdOrderByUpdatedAtDesc(c.getId()).stream()
                            .map(v -> v.getMake() + " " + v.getModel() + " (" + v.getPlateNumber() + ")")
                            .toList();
                    int visits = jobRepository.findByCustomerRecordIdOrderByCreatedAtDesc(c.getId()).size();
                    return new CustomerLookupDto(c.getId(), c.getName(), c.getPhoneWhatsapp(), plates, visits);
                })
                .toList();

        return new LookupResponse(vehicles, customers);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<AuthDtos.ErrorResponse> handleStatus(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(new AuthDtos.ErrorResponse(ex.getReason() != null ? ex.getReason() : "Request failed."));
    }

    private void requireStaff(Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal p) || !p.role().isStaff()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Shop staff access required.");
        }
    }

    public record HistoryRow(String jobCode, String title, JobStatus status, BigDecimal totalAmount, Instant createdAt) {}
    public record VehicleLookupDto(
            UUID vehicleId,
            String make,
            String model,
            int modelYear,
            String plateNumber,
            int mileageKm,
            UUID customerId,
            String customerName,
            String customerPhone,
            List<HistoryRow> recentJobs
    ) {}
    public record CustomerLookupDto(UUID customerId, String name, String phoneWhatsapp, List<String> bikes, int totalVisits) {}
    public record LookupResponse(List<VehicleLookupDto> vehicles, List<CustomerLookupDto> customers) {}
}

package com.motoplanet.shop;

import com.motoplanet.auth.AuthDtos;
import com.motoplanet.auth.JwtTokenService;
import com.motoplanet.auth.UserAccount;
import com.motoplanet.auth.UserRepository;
import com.motoplanet.auth.UserRole;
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
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/vehicles")
public class VehicleController {

    private final VehicleRepository vehicleRepository;
    private final UserRepository userRepository;

    public VehicleController(VehicleRepository vehicleRepository, UserRepository userRepository) {
        this.vehicleRepository = vehicleRepository;
        this.userRepository = userRepository;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public List<VehicleDto> list(Authentication authentication) {
        JwtTokenService.VerifiedPrincipal principal = requirePrincipal(authentication);
        List<Vehicle> vehicles = principal.role().isStaff()
                ? vehicleRepository.findAllByOrderByCreatedAtDesc()
                : vehicleRepository.findByOwnerIdOrderByCreatedAtDesc(principal.userId());
        return vehicles.stream().map(VehicleDto::from).toList();
    }

    @PostMapping
    @Transactional
    public ResponseEntity<VehicleDto> create(
            @RequestBody CreateVehicleRequest request,
            Authentication authentication
    ) {
        JwtTokenService.VerifiedPrincipal principal = requirePrincipal(authentication);
        if (principal.role() != UserRole.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Owner/Admin access required.");
        }
        if (isBlank(request.make()) || isBlank(request.model()) || isBlank(request.plateNumber())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Make, model, and plate number are required.");
        }
        if (request.modelYear() < 1950 || request.modelYear() > 2100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid model year.");
        }

        UserAccount owner = userRepository.findById(principal.userId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account not found."));

        Vehicle vehicle = new Vehicle();
        vehicle.setOwner(owner);
        vehicle.setMake(request.make().trim());
        vehicle.setModel(request.model().trim());
        vehicle.setModelYear(request.modelYear());
        vehicle.setPlateNumber(request.plateNumber().trim().toUpperCase());
        vehicle.setVin(blankToNull(request.vin()));
        vehicle.setMileageKm(Math.max(0, request.mileageKm()));
        vehicle.setNotes(blankToNull(request.notes()));

        return ResponseEntity.status(HttpStatus.CREATED)
                .body(VehicleDto.from(vehicleRepository.save(vehicle)));
    }

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Void> delete(@PathVariable UUID id, Authentication authentication) {
        JwtTokenService.VerifiedPrincipal principal = requirePrincipal(authentication);
        if (principal.role() != UserRole.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Owner/Admin access required.");
        }
        Vehicle vehicle = vehicleRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Vehicle not found."));
        vehicleRepository.delete(vehicle);
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<AuthDtos.ErrorResponse> handleStatusException(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(new AuthDtos.ErrorResponse(ex.getReason() != null ? ex.getReason() : "Request failed."));
    }

    private JwtTokenService.VerifiedPrincipal requirePrincipal(Authentication authentication) {
        if (authentication == null || !(authentication.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal principal)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required.");
        }
        return principal;
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    private String blankToNull(String value) {
        return isBlank(value) ? null : value.trim();
    }

    public record CreateVehicleRequest(
            String make,
            String model,
            int modelYear,
            String plateNumber,
            String vin,
            int mileageKm,
            String notes
    ) {}

    public record VehicleDto(
            UUID id,
            UUID ownerId,
            String ownerName,
            String make,
            String model,
            int modelYear,
            String plateNumber,
            String vin,
            int mileageKm,
            String notes,
            Instant createdAt
    ) {
        public static VehicleDto from(Vehicle v) {
            return new VehicleDto(
                    v.getId(),
                    v.getOwner().getId(),
                    v.getOwner().getDisplayName(),
                    v.getMake(),
                    v.getModel(),
                    v.getModelYear(),
                    v.getPlateNumber(),
                    v.getVin(),
                    v.getMileageKm(),
                    v.getNotes(),
                    v.getCreatedAt()
            );
        }
    }
}

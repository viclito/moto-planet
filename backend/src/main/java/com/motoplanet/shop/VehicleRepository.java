package com.motoplanet.shop;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface VehicleRepository extends JpaRepository<Vehicle, UUID> {
    List<Vehicle> findByOwnerIdOrderByCreatedAtDesc(UUID ownerId);
    List<Vehicle> findAllByOrderByCreatedAtDesc();
    List<Vehicle> findByPlateNumberContainingIgnoreCaseOrderByUpdatedAtDesc(String plate);
    Optional<Vehicle> findFirstByPlateNumberIgnoreCase(String plate);
    List<Vehicle> findByCustomerRecordIdOrderByUpdatedAtDesc(UUID customerRecordId);
}

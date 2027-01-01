package com.motoplanet.shop;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ServiceJobRepository extends JpaRepository<ServiceJob, UUID> {
    List<ServiceJob> findByCustomerIdOrderByCreatedAtDesc(UUID customerId);
    List<ServiceJob> findAllByOrderByCreatedAtDesc();
    Optional<ServiceJob> findByTrackingToken(String trackingToken);
    Optional<ServiceJob> findFirstByJobCodeIgnoreCase(String jobCode);
    List<ServiceJob> findByVehicleIdOrderByCreatedAtDesc(UUID vehicleId);
    List<ServiceJob> findByCustomerRecordIdOrderByCreatedAtDesc(UUID customerRecordId);
    long countByStatusIn(Collection<JobStatus> statuses);
}

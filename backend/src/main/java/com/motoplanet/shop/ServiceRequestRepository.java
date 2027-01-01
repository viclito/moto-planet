package com.motoplanet.shop;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ServiceRequestRepository extends JpaRepository<ServiceRequest, UUID> {
    Optional<ServiceRequest> findByTrackingToken(String trackingToken);
    Optional<ServiceRequest> findFirstByRequestCodeIgnoreCase(String requestCode);
    List<ServiceRequest> findByStatusInOrderByExpectedArrivalAtAsc(List<ServiceRequestStatus> statuses);
    List<ServiceRequest> findAllByOrderByExpectedArrivalAtAsc();
    long countByStatus(ServiceRequestStatus status);
    long countByCustomerPhoneAndStatusInAndCreatedAtAfter(
            String customerPhone,
            List<ServiceRequestStatus> statuses,
            Instant after
    );
}

package com.motoplanet.shop;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface JobLineItemRepository extends JpaRepository<JobLineItem, UUID> {
    List<JobLineItem> findByJobIdOrderByCreatedAtAsc(UUID jobId);
}

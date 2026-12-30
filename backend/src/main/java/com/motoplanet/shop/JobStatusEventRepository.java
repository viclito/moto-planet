package com.motoplanet.shop;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface JobStatusEventRepository extends JpaRepository<JobStatusEvent, UUID> {
    List<JobStatusEvent> findByJobIdOrderByChangedAtAsc(UUID jobId);
}

package com.motoplanet.shop;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PartPriceAuditLogRepository extends JpaRepository<PartPriceAuditLog, UUID> {
    List<PartPriceAuditLog> findTop100ByOrderByChangedAtDesc();
    List<PartPriceAuditLog> findByPartItemIdOrderByChangedAtDesc(UUID partItemId);
}

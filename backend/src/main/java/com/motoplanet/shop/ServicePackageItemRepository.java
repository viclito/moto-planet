package com.motoplanet.shop;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ServicePackageItemRepository extends JpaRepository<ServicePackageItem, UUID> {
    List<ServicePackageItem> findByServicePackageId(UUID packageId);
}

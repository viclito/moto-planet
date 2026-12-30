package com.motoplanet.shop;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PartCatalogItemRepository extends JpaRepository<PartCatalogItem, UUID> {
    List<PartCatalogItem> findAllByOrderByBrandAscNameAsc();
    List<PartCatalogItem> findByBrandIgnoreCaseOrderByNameAsc(String brand);
}

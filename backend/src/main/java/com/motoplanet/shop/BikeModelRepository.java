package com.motoplanet.shop;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BikeModelRepository extends JpaRepository<BikeModel, UUID> {
    List<BikeModel> findAllByOrderByBrandAscModelNameAsc();
    List<BikeModel> findByBrandIgnoreCaseOrderByModelNameAsc(String brand);
}

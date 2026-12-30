package com.motoplanet.shop;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ShopMechanicRepository extends JpaRepository<ShopMechanic, UUID> {
    List<ShopMechanic> findByActiveTrueOrderByNameAsc();
    Optional<ShopMechanic> findFirstByEmailIgnoreCaseAndActiveTrue(String email);
}

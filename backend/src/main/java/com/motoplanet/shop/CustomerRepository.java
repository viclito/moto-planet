package com.motoplanet.shop;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CustomerRepository extends JpaRepository<Customer, UUID> {
    Optional<Customer> findFirstByPhoneWhatsapp(String phoneWhatsapp);
    List<Customer> findByPhoneWhatsappContainingOrNameContainingIgnoreCaseOrderByUpdatedAtDesc(
            String phoneQuery,
            String nameQuery
    );
    List<Customer> findAllByOrderByUpdatedAtDesc();
}

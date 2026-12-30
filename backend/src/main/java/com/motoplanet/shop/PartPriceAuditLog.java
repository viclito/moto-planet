package com.motoplanet.shop;

import com.motoplanet.auth.UserAccount;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "part_price_audit_log")
public class PartPriceAuditLog {

    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "part_item_id")
    private PartCatalogItem partItem;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "job_id")
    private ServiceJob job;

    @Column(name = "part_label", nullable = false, length = 140)
    private String partLabel;

    @Column(name = "old_price", nullable = false, precision = 10, scale = 2)
    private BigDecimal oldPrice;

    @Column(name = "new_price", nullable = false, precision = 10, scale = 2)
    private BigDecimal newPrice;

    @Column(name = "updated_catalog", nullable = false)
    private boolean updatedCatalog;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "changed_by_user_id")
    private UserAccount changedBy;

    @Column(name = "changed_by_name", nullable = false, length = 120)
    private String changedByName;

    @Column(name = "changed_at", nullable = false)
    private Instant changedAt;

    @PrePersist
    void onCreate() {
        if (this.id == null) this.id = UUID.randomUUID();
        if (this.changedAt == null) this.changedAt = Instant.now();
    }

    public UUID getId() { return id; }
    public PartCatalogItem getPartItem() { return partItem; }
    public void setPartItem(PartCatalogItem partItem) { this.partItem = partItem; }
    public ServiceJob getJob() { return job; }
    public void setJob(ServiceJob job) { this.job = job; }
    public String getPartLabel() { return partLabel; }
    public void setPartLabel(String partLabel) { this.partLabel = partLabel; }
    public BigDecimal getOldPrice() { return oldPrice; }
    public void setOldPrice(BigDecimal oldPrice) { this.oldPrice = oldPrice; }
    public BigDecimal getNewPrice() { return newPrice; }
    public void setNewPrice(BigDecimal newPrice) { this.newPrice = newPrice; }
    public boolean isUpdatedCatalog() { return updatedCatalog; }
    public void setUpdatedCatalog(boolean updatedCatalog) { this.updatedCatalog = updatedCatalog; }
    public UserAccount getChangedBy() { return changedBy; }
    public void setChangedBy(UserAccount changedBy) { this.changedBy = changedBy; }
    public String getChangedByName() { return changedByName; }
    public void setChangedByName(String changedByName) { this.changedByName = changedByName; }
    public Instant getChangedAt() { return changedAt; }
}

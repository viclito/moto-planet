package com.motoplanet.shop;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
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
@Table(name = "job_line_items")
public class JobLineItem {

    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "job_id", nullable = false)
    private ServiceJob job;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "part_item_id")
    private PartCatalogItem partItem;

    @Enumerated(EnumType.STRING)
    @Column(name = "item_type", nullable = false, length = 16)
    private LineItemType itemType = LineItemType.PART;

    @Column(name = "label_snapshot", nullable = false, length = 140)
    private String labelSnapshot;

    @Column(name = "unit_price_snapshot", nullable = false, precision = 10, scale = 2)
    private BigDecimal unitPriceSnapshot;

    @Column(nullable = false)
    private int quantity = 1;

    @Column(name = "line_total", nullable = false, precision = 10, scale = 2)
    private BigDecimal lineTotal;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (this.id == null) this.id = UUID.randomUUID();
        if (this.createdAt == null) this.createdAt = Instant.now();
        recalculateTotal();
    }

    public void recalculateTotal() {
        this.lineTotal = unitPriceSnapshot.multiply(BigDecimal.valueOf(Math.max(1, quantity)));
    }

    public UUID getId() { return id; }
    public ServiceJob getJob() { return job; }
    public void setJob(ServiceJob job) { this.job = job; }
    public PartCatalogItem getPartItem() { return partItem; }
    public void setPartItem(PartCatalogItem partItem) { this.partItem = partItem; }
    public LineItemType getItemType() { return itemType; }
    public void setItemType(LineItemType itemType) { this.itemType = itemType; }
    public String getLabelSnapshot() { return labelSnapshot; }
    public void setLabelSnapshot(String labelSnapshot) { this.labelSnapshot = labelSnapshot; }
    public BigDecimal getUnitPriceSnapshot() { return unitPriceSnapshot; }
    public void setUnitPriceSnapshot(BigDecimal unitPriceSnapshot) { this.unitPriceSnapshot = unitPriceSnapshot; }
    public int getQuantity() { return quantity; }
    public void setQuantity(int quantity) { this.quantity = quantity; }
    public BigDecimal getLineTotal() { return lineTotal; }
    public Instant getCreatedAt() { return createdAt; }
}

package com.motoplanet.shop;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "shop_settings")
public class ShopSettings {

    @Id
    private Integer id = 1;

    @Column(name = "shop_name", nullable = false, length = 120)
    private String shopName;

    @Column(name = "shop_name_tamil", nullable = false, length = 120)
    private String shopNameTamil;

    @Column(name = "proprietor_name", nullable = false, length = 100)
    private String proprietorName;

    @Column(nullable = false, length = 160)
    private String location;

    @Column(name = "phone_whatsapp", nullable = false, length = 24)
    private String phoneWhatsapp;

    @Column(name = "currency_symbol", nullable = false, length = 8)
    private String currencySymbol;

    @Column(name = "country_code", nullable = false, length = 8)
    private String countryCode;

    @Column(name = "gst_enabled", nullable = false)
    private boolean gstEnabled;

    @Column(name = "gst_percent", nullable = false, precision = 5, scale = 2)
    private BigDecimal gstPercent;

    @Column(name = "tamil_whatsapp", nullable = false)
    private boolean tamilWhatsapp;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PreUpdate
    void onUpdate() { this.updatedAt = Instant.now(); }

    public Integer getId() { return id; }
    public String getShopName() { return shopName; }
    public String getShopNameTamil() { return shopNameTamil; }
    public String getProprietorName() { return proprietorName; }
    public String getLocation() { return location; }
    public String getPhoneWhatsapp() { return phoneWhatsapp; }
    public String getCurrencySymbol() { return currencySymbol; }
    public String getCountryCode() { return countryCode; }
    public boolean isGstEnabled() { return gstEnabled; }
    public void setGstEnabled(boolean gstEnabled) { this.gstEnabled = gstEnabled; }
    public BigDecimal getGstPercent() { return gstPercent; }
    public void setGstPercent(BigDecimal gstPercent) { this.gstPercent = gstPercent; }
    public boolean isTamilWhatsapp() { return tamilWhatsapp; }
    public void setTamilWhatsapp(boolean tamilWhatsapp) { this.tamilWhatsapp = tamilWhatsapp; }
    public Instant getUpdatedAt() { return updatedAt; }
}

package com.motoplanet.auth;

public enum UserRole {
    CUSTOMER,
    MECHANIC,
    ADMIN;

    public boolean isStaff() {
        return this == MECHANIC || this == ADMIN;
    }
}

package com.motoplanet.shop;

public enum JobStatus {
    RECEIVED,
    PENDING,
    DIAGNOSING,
    WAITING_PARTS,
    IN_PROGRESS,
    READY,
    DELIVERED,
    COMPLETED,
    CANCELLED;

    public boolean isInCustody() {
        return this != DELIVERED && this != COMPLETED && this != CANCELLED;
    }

    public boolean isDone() {
        return this == DELIVERED || this == COMPLETED;
    }
}

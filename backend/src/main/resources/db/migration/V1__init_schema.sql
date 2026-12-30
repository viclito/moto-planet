CREATE TABLE users (
    id              UUID PRIMARY KEY,
    google_sub      VARCHAR(128) NOT NULL UNIQUE,
    email           VARCHAR(255) NOT NULL UNIQUE,
    username        VARCHAR(60) UNIQUE,
    password_hash   VARCHAR(120),
    display_name    VARCHAR(120) NOT NULL,
    avatar_url      TEXT,
    role            VARCHAR(24) NOT NULL DEFAULT 'CUSTOMER',
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE TABLE vehicles (
    id              UUID PRIMARY KEY,
    owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    make            VARCHAR(60) NOT NULL,
    model           VARCHAR(80) NOT NULL,
    model_year      INTEGER NOT NULL,
    plate_number    VARCHAR(32) NOT NULL,
    vin             VARCHAR(40),
    mileage_km      INTEGER NOT NULL DEFAULT 0,
    notes           TEXT,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_vehicles_owner_id ON vehicles(owner_id);

CREATE TABLE service_jobs (
    id                    UUID PRIMARY KEY,
    job_code              VARCHAR(24) NOT NULL UNIQUE,
    customer_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vehicle_id            UUID REFERENCES vehicles(id) ON DELETE SET NULL,
    assigned_mechanic_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    title                 VARCHAR(140) NOT NULL,
    description           TEXT,
    status                VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    priority              VARCHAR(16) NOT NULL DEFAULT 'NORMAL',
    estimated_cost        NUMERIC(10, 2),
    scheduled_for         TIMESTAMP WITH TIME ZONE,
    created_at            TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_service_jobs_customer_id ON service_jobs(customer_id);
CREATE INDEX idx_service_jobs_status ON service_jobs(status);

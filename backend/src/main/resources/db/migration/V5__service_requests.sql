-- Moto Planet v5: Customer pre-booking requests (NEW -> ACCEPTED -> ARRIVED -> service_jobs / DECLINED)
CREATE TABLE IF NOT EXISTS service_requests (
    id                   UUID PRIMARY KEY,
    request_code         VARCHAR(16) NOT NULL UNIQUE,
    tracking_token       VARCHAR(40) NOT NULL UNIQUE,
    customer_name        VARCHAR(120) NOT NULL,
    customer_phone       VARCHAR(24) NOT NULL,
    make                 VARCHAR(60) NOT NULL,
    model                VARCHAR(80) NOT NULL,
    plate_number         VARCHAR(32),
    complaints           TEXT NOT NULL,
    package_id           UUID REFERENCES service_packages(id) ON DELETE SET NULL,
    expected_arrival_at  TIMESTAMP WITH TIME ZONE NOT NULL,
    arrival_slot         VARCHAR(40),
    status               VARCHAR(20) NOT NULL DEFAULT 'NEW',
    accepted_by_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    accepted_at          TIMESTAMP WITH TIME ZONE,
    staff_note           VARCHAR(240),
    converted_job_id     UUID REFERENCES service_jobs(id) ON DELETE SET NULL,
    arrived_at           TIMESTAMP WITH TIME ZONE,
    created_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_requests_status ON service_requests(status);
CREATE INDEX IF NOT EXISTS idx_service_requests_arrival ON service_requests(expected_arrival_at);
CREATE INDEX IF NOT EXISTS idx_service_requests_phone_created ON service_requests(customer_phone, created_at DESC);

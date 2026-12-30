-- Moto Planet v1 Workshop Pivot
-- Mechanic-only shop management with public /track/{token}, per-bike parts catalog,
-- inline price audit log, 1-tap service packages, job types, custody timing, and payments.

-- 1. Shop settings (single-row config for optional Tamil & GST toggles)
CREATE TABLE shop_settings (
    id                  INTEGER PRIMARY KEY,
    shop_name           VARCHAR(120) NOT NULL DEFAULT 'Moto Planet - Work & Service',
    shop_name_tamil     VARCHAR(120) NOT NULL DEFAULT 'மோட்டோ பிளானட்',
    proprietor_name     VARCHAR(100) NOT NULL DEFAULT 'J. Vigin',
    location            VARCHAR(160) NOT NULL DEFAULT 'Keezh Pammam, Marthandam',
    phone_whatsapp      VARCHAR(24) NOT NULL DEFAULT '+916382073358',
    currency_symbol     VARCHAR(8) NOT NULL DEFAULT '₹',
    country_code        VARCHAR(8) NOT NULL DEFAULT '+91',
    gst_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    gst_percent         NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
    tamil_whatsapp      BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

INSERT INTO shop_settings (id) VALUES (1);

-- 2. Customers (no app login required)
CREATE TABLE customers (
    id              UUID PRIMARY KEY,
    name            VARCHAR(120) NOT NULL,
    phone_whatsapp  VARCHAR(24) NOT NULL,
    notes           TEXT,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_customers_phone ON customers(phone_whatsapp);

-- 3. Bike models catalog (KTM, Bajaj, Honda, TVS, Hero, Yamaha)
CREATE TABLE bike_models (
    id          UUID PRIMARY KEY,
    brand       VARCHAR(40) NOT NULL,
    model_name  VARCHAR(80) NOT NULL,
    created_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_bike_models_brand ON bike_models(brand);

-- 4. Per-bike parts & consumables catalog (bike_model_id NULL = universal item like oils)
CREATE TABLE part_catalog_items (
    id              UUID PRIMARY KEY,
    bike_model_id   UUID REFERENCES bike_models(id) ON DELETE SET NULL,
    brand           VARCHAR(40) NOT NULL DEFAULT 'UNIVERSAL',
    name            VARCHAR(120) NOT NULL,
    category        VARCHAR(40) NOT NULL DEFAULT 'PART',
    default_price   NUMERIC(10, 2) NOT NULL,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_part_catalog_brand ON part_catalog_items(brand);
CREATE INDEX idx_part_catalog_model ON part_catalog_items(bike_model_id);

-- 5. 1-tap service packages (e.g., General Service)
CREATE TABLE service_packages (
    id          UUID PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    brand       VARCHAR(40) NOT NULL DEFAULT 'UNIVERSAL',
    description VARCHAR(200),
    created_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE TABLE service_package_items (
    id              UUID PRIMARY KEY,
    package_id      UUID NOT NULL REFERENCES service_packages(id) ON DELETE CASCADE,
    part_item_id    UUID REFERENCES part_catalog_items(id) ON DELETE SET NULL,
    item_type       VARCHAR(16) NOT NULL DEFAULT 'PART',
    label           VARCHAR(120) NOT NULL,
    unit_price      NUMERIC(10, 2) NOT NULL,
    quantity        INTEGER NOT NULL DEFAULT 1
);

-- 6. Extend vehicles for mechanic-managed bikes
ALTER TABLE vehicles ADD COLUMN customer_record_id UUID REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE vehicles ADD COLUMN bike_model_id UUID REFERENCES bike_models(id) ON DELETE SET NULL;
CREATE INDEX idx_vehicles_plate ON vehicles(plate_number);

-- 7. Extend service_jobs for custody tracking, job type, mechanic assignment, payments, public tracking
ALTER TABLE service_jobs ADD COLUMN customer_record_id UUID REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE service_jobs ADD COLUMN job_type VARCHAR(32) NOT NULL DEFAULT 'QUICK_SERVICE';
ALTER TABLE service_jobs ADD COLUMN tracking_token VARCHAR(40) UNIQUE;
ALTER TABLE service_jobs ADD COLUMN received_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE service_jobs ADD COLUMN promised_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE service_jobs ADD COLUMN delivered_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE service_jobs ADD COLUMN last_whatsapp_sent_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE service_jobs ADD COLUMN payment_status VARCHAR(16) NOT NULL DEFAULT 'UNPAID';
ALTER TABLE service_jobs ADD COLUMN payment_method VARCHAR(16);
ALTER TABLE service_jobs ADD COLUMN paid_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE service_jobs ADD COLUMN paid_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE service_jobs ADD COLUMN total_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE service_jobs ADD COLUMN gst_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;

UPDATE service_jobs SET received_at = created_at WHERE received_at IS NULL;

CREATE INDEX idx_service_jobs_tracking_token ON service_jobs(tracking_token);
CREATE INDEX idx_service_jobs_job_type ON service_jobs(job_type);

-- 8. Stage transition timeline (feeds both customer tracking & mechanic time-in-stage)
CREATE TABLE job_status_events (
    id                  UUID PRIMARY KEY,
    job_id              UUID NOT NULL REFERENCES service_jobs(id) ON DELETE CASCADE,
    status              VARCHAR(24) NOT NULL,
    note                VARCHAR(240),
    changed_by_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    changed_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_job_status_events_job_id ON job_status_events(job_id);

-- 9. Snapshotted bill line items (parts & labor) — immune to future catalog edits
CREATE TABLE job_line_items (
    id                      UUID PRIMARY KEY,
    job_id                  UUID NOT NULL REFERENCES service_jobs(id) ON DELETE CASCADE,
    part_item_id            UUID REFERENCES part_catalog_items(id) ON DELETE SET NULL,
    item_type               VARCHAR(16) NOT NULL,
    label_snapshot          VARCHAR(140) NOT NULL,
    unit_price_snapshot     NUMERIC(10, 2) NOT NULL,
    quantity                INTEGER NOT NULL DEFAULT 1,
    line_total              NUMERIC(10, 2) NOT NULL,
    created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_job_line_items_job_id ON job_line_items(job_id);

-- 10. Audit trail for inline price edits
CREATE TABLE part_price_audit_log (
    id                  UUID PRIMARY KEY,
    part_item_id        UUID REFERENCES part_catalog_items(id) ON DELETE SET NULL,
    job_id              UUID REFERENCES service_jobs(id) ON DELETE SET NULL,
    part_label          VARCHAR(140) NOT NULL,
    old_price           NUMERIC(10, 2) NOT NULL,
    new_price           NUMERIC(10, 2) NOT NULL,
    updated_catalog     BOOLEAN NOT NULL DEFAULT FALSE,
    changed_by_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    changed_by_name     VARCHAR(120) NOT NULL,
    changed_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_price_audit_part_id ON part_price_audit_log(part_item_id);

-- 11. Shop mechanics roster (simple selectable names for 3-4 team members + owner)
CREATE TABLE shop_mechanics (
    id          UUID PRIMARY KEY,
    name        VARCHAR(80) NOT NULL,
    specialty   VARCHAR(80),
    active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

INSERT INTO shop_mechanics (id, name, specialty) VALUES
    ('11111111-1111-1111-1111-111111111101', 'J. Vigin (Owner)', 'Diagnostics & Rebuilds'),
    ('11111111-1111-1111-1111-111111111102', 'Mechanic 1', 'Quick Service & Oils'),
    ('11111111-1111-1111-1111-111111111103', 'Mechanic 2', 'Engine & Brakes'),
    ('11111111-1111-1111-1111-111111111104', 'Mechanic 3', 'Electrical & Body Work');

ALTER TABLE service_jobs ADD COLUMN assigned_mechanic_label VARCHAR(80);

-- 12. Starter bike models matching the Moto Planet banner
INSERT INTO bike_models (id, brand, model_name) VALUES
    ('22222222-2222-2222-2222-222222222201', 'KTM', 'Duke 250'),
    ('22222222-2222-2222-2222-222222222202', 'KTM', 'Duke 200'),
    ('22222222-2222-2222-2222-222222222203', 'KTM', 'RC 200'),
    ('22222222-2222-2222-2222-222222222204', 'Bajaj', 'Pulsar NS200'),
    ('22222222-2222-2222-2222-222222222205', 'Bajaj', 'Pulsar 150'),
    ('22222222-2222-2222-2222-222222222206', 'Honda', 'Activa 6G'),
    ('22222222-2222-2222-2222-222222222207', 'Honda', 'Shine SP125'),
    ('22222222-2222-2222-2222-222222222208', 'TVS', 'Apache RTR 160'),
    ('22222222-2222-2222-2222-222222222209', 'TVS', 'NTorq 125'),
    ('22222222-2222-2222-2222-222222222210', 'Hero', 'Splendor Plus'),
    ('22222222-2222-2222-2222-222222222211', 'Yamaha', 'MT-15'),
    ('22222222-2222-2222-2222-222222222212', 'Yamaha', 'R15 V4');

-- 13. Starter parts & consumables catalog (INR rates, editable inline!)
INSERT INTO part_catalog_items (id, bike_model_id, brand, name, category, default_price) VALUES
    ('33333333-3333-3333-3333-333333333301', NULL, 'UNIVERSAL', 'Motul 7100 10W50 (1.5L)', 'OIL', 1450.00),
    ('33333333-3333-3333-3333-333333333302', NULL, 'UNIVERSAL', 'Motul 5100 10W40 (1L)', 'OIL', 720.00),
    ('33333333-3333-3333-3333-333333333303', NULL, 'UNIVERSAL', 'Rowe Motor Oil 20W40 (1L)', 'OIL', 490.00),
    ('33333333-3333-3333-3333-333333333304', NULL, 'UNIVERSAL', 'Chain Lube & Clean', 'CONSUMABLE', 220.00),
    ('33333333-3333-3333-3333-333333333305', NULL, 'UNIVERSAL', 'Spark Plug (NGK)', 'PART', 180.00),
    ('33333333-3333-3333-3333-333333333306', '22222222-2222-2222-2222-222222222201', 'KTM', 'KTM Oil Filter Kit', 'PART', 260.00),
    ('33333333-3333-3333-3333-333333333307', '22222222-2222-2222-2222-222222222201', 'KTM', 'Front Brake Pad Set (Duke 250)', 'PART', 680.00),
    ('33333333-3333-3333-3333-333333333308', '22222222-2222-2222-2222-222222222201', 'KTM', 'Chain Sprocket Kit (Duke 250)', 'PART', 2450.00),
    ('33333333-3333-3333-3333-333333333309', '22222222-2222-2222-2222-222222222204', 'Bajaj', 'Clutch Plate Set (NS200)', 'PART', 1180.00),
    ('33333333-3333-3333-3333-333333333310', '22222222-2222-2222-2222-222222222204', 'Bajaj', 'Air Filter (Pulsar NS200)', 'PART', 240.00),
    ('33333333-3333-3333-3333-333333333311', '22222222-2222-2222-2222-222222222206', 'Honda', 'Air Filter (Activa 6G)', 'PART', 210.00),
    ('33333333-3333-3333-3333-333333333312', '22222222-2222-2222-2222-222222222206', 'Honda', 'Rear Brake Shoe (Activa 6G)', 'PART', 260.00),
    ('33333333-3333-3333-3333-333333333313', '22222222-2222-2222-2222-222222222208', 'TVS', 'Front Brake Pad (Apache RTR)', 'PART', 420.00),
    ('33333333-3333-3333-3333-333333333314', '22222222-2222-2222-2222-222222222210', 'Hero', 'Clutch Cable (Splendor Plus)', 'PART', 135.00),
    ('33333333-3333-3333-3333-333333333315', '22222222-2222-2222-2222-222222222211', 'Yamaha', 'Oil Filter (MT-15 / R15)', 'PART', 195.00),
    ('33333333-3333-3333-3333-333333333316', '22222222-2222-2222-2222-222222222211', 'Yamaha', 'Chain Sprocket Kit (MT-15)', 'PART', 2150.00);

-- 14. Starter 1-tap service packages
INSERT INTO service_packages (id, name, brand, description) VALUES
    ('44444444-4444-4444-4444-444444444401', 'General Service (Standard)', 'UNIVERSAL', 'Engine oil, chain lube, spark plug check & full service labor'),
    ('44444444-4444-4444-4444-444444444402', 'KTM Performance Service', 'KTM', 'Motul 7100 1.5L, KTM oil filter, chain lube & service labor');

INSERT INTO service_package_items (id, package_id, part_item_id, item_type, label, unit_price, quantity) VALUES
    ('55555555-5555-5555-5555-555555555501', '44444444-4444-4444-4444-444444444401', '33333333-3333-3333-3333-333333333303', 'PART', 'Rowe Motor Oil 20W40 (1L)', 490.00, 1),
    ('55555555-5555-5555-5555-555555555502', '44444444-4444-4444-4444-444444444401', '33333333-3333-3333-3333-333333333304', 'PART', 'Chain Lube & Clean', 220.00, 1),
    ('55555555-5555-5555-5555-555555555503', '44444444-4444-4444-4444-444444444401', NULL, 'LABOR', 'General Service Labor', 450.00, 1),
    ('55555555-5555-5555-5555-555555555504', '44444444-4444-4444-4444-444444444402', '33333333-3333-3333-3333-333333333301', 'PART', 'Motul 7100 10W50 (1.5L)', 1450.00, 1),
    ('55555555-5555-5555-5555-555555555505', '44444444-4444-4444-4444-444444444402', '33333333-3333-3333-3333-333333333306', 'PART', 'KTM Oil Filter Kit', 260.00, 1),
    ('55555555-5555-5555-5555-555555555506', '44444444-4444-4444-4444-444444444402', '33333333-3333-3333-3333-333333333304', 'PART', 'Chain Lube & Clean', 220.00, 1),
    ('55555555-5555-5555-5555-555555555507', '44444444-4444-4444-4444-444444444402', NULL, 'LABOR', 'KTM Service Labor', 650.00, 1);

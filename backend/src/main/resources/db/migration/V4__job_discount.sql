-- V4: Optional flat discount amount applied to service job bills before GST

ALTER TABLE service_jobs ADD COLUMN discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;

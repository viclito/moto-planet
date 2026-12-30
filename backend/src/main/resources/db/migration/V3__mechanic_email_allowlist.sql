-- V3: Employee email allowlist & role-based access (ADMIN vs MECHANIC)

ALTER TABLE shop_mechanics ADD COLUMN email VARCHAR(160);
ALTER TABLE shop_mechanics ADD COLUMN access_role VARCHAR(16) NOT NULL DEFAULT 'MECHANIC';

UPDATE shop_mechanics
SET access_role = 'ADMIN'
WHERE id = '11111111-1111-1111-1111-111111111101';

-- Backfill existing owner/admin email onto the Owner mechanic row so existing login keeps working
UPDATE shop_mechanics
SET email = (
    SELECT LOWER(u.email)
    FROM users u
    WHERE u.role = 'ADMIN'
    ORDER BY u.created_at ASC
    LIMIT 1
)
WHERE id = '11111111-1111-1111-1111-111111111101'
  AND email IS NULL;

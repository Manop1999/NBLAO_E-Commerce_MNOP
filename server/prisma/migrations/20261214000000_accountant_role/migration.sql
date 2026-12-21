-- P1-01: sixth staff role, ACCOUNTANT (sees orders, payments and invoices; verifies payments; never edits catalog
-- or prices). Additive only: a new enum value at the end, no existing row changes. The privileged-email CHECK
-- constraint already treats every role other than SUPER_ADMIN/ADMIN as non-privileged, so it needs no change.
ALTER TYPE "StaffRole" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';

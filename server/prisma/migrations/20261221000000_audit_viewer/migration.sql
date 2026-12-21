-- P1-04: audit log viewer.
-- * Actor type gets its own enum with SYSTEM (SubjectType stays STAFF/CUSTOMER for tokens and sessions).
-- * actor_role: snapshot of a staff actor's role at the time of the event.
-- * entity_type / entity_id: the business document an event is about.
-- * Indexes for the viewer filters.
-- ALTER TABLE does not fire the row-level append-only trigger; existing rows are kept unchanged in meaning.

CREATE TYPE "AuditActorType" AS ENUM ('STAFF', 'CUSTOMER', 'SYSTEM');

ALTER TABLE "audit_events"
  ALTER COLUMN "actor_type" TYPE "AuditActorType" USING ("actor_type"::text::"AuditActorType");

ALTER TABLE "audit_events"
  ADD COLUMN "actor_role" "StaffRole",
  ADD COLUMN "entity_type" TEXT,
  ADD COLUMN "entity_id" UUID;

ALTER TABLE "audit_events"
  ADD CONSTRAINT "audit_events_actor_role_staff_only" CHECK ("actor_role" IS NULL OR "actor_type" = 'STAFF'),
  ADD CONSTRAINT "audit_events_system_actor_no_id" CHECK ("actor_type" IS DISTINCT FROM 'SYSTEM' OR "actor_id" IS NULL),
  ADD CONSTRAINT "audit_events_entity_pair" CHECK (("entity_type" IS NULL) = ("entity_id" IS NULL));

CREATE INDEX "audit_events_actor_id_at_idx" ON "audit_events"("actor_id", "at");
CREATE INDEX "audit_events_type_at_idx" ON "audit_events"("type", "at");
CREATE INDEX "audit_events_entity_type_entity_id_at_idx" ON "audit_events"("entity_type", "entity_id", "at");

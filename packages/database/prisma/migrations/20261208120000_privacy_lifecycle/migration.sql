-- Phase 6B: stop destructive cascades and add privacy lifecycle tables. Adds columns, tables, indexes and
-- constraints only: no existing row is deleted or rewritten. Prisma runs this file as one transaction.
-- Prisma runs the statements one by one; the explicit transaction makes a failure leave nothing behind.
BEGIN;
SET LOCAL lock_timeout = '10s';

-- CreateEnum
CREATE TYPE "LegalHoldSubject" AS ENUM ('USER', 'ROOM', 'GAME_SESSION');

-- DropForeignKey
ALTER TABLE "room" DROP CONSTRAINT "room_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "room_member" DROP CONSTRAINT "room_member_userId_fkey";

-- DropForeignKey
ALTER TABLE "game_session" DROP CONSTRAINT "game_session_roomId_fkey";

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "room" ALTER COLUMN "ownerId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "account_deletion" (
    "id" UUID NOT NULL,
    "userIdHmac" TEXT NOT NULL,
    "keyCheck" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_deletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_hold" (
    "id" UUID NOT NULL,
    "subjectType" "LegalHoldSubject" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "legal_hold_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "account_deletion_userIdHmac_key" ON "account_deletion"("userIdHmac");

-- CreateIndex
CREATE INDEX "account_deletion_deletedAt_idx" ON "account_deletion"("deletedAt");

-- CreateIndex
CREATE INDEX "legal_hold_subjectType_subjectId_idx" ON "legal_hold"("subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "user_lastActiveAt_idx" ON "user"("lastActiveAt");

-- CreateIndex
CREATE INDEX "session_expiresAt_idx" ON "session"("expiresAt");

-- CreateIndex
CREATE INDEX "room_status_closedAt_idx" ON "room"("status", "closedAt");

-- CreateIndex
CREATE INDEX "room_ownerId_idx" ON "room"("ownerId");

-- CreateIndex
CREATE INDEX "game_session_status_endedAt_idx" ON "game_session"("status", "endedAt");

-- CreateIndex
CREATE INDEX "game_session_players_idx" ON "game_session" USING GIN ("players" jsonb_path_ops);

-- AddForeignKey
ALTER TABLE "room" ADD CONSTRAINT "room_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_member" ADD CONSTRAINT "room_member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_session" ADD CONSTRAINT "game_session_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An open room always has an owner. With ON DELETE SET NULL this also makes a direct delete of an account
-- that still owns an open room fail instead of orphaning the room. (Not expressible in the Prisma schema.)
ALTER TABLE "room" ADD CONSTRAINT "room_open_has_owner" CHECK ("status" = 'CLOSED' OR "ownerId" IS NOT NULL);

-- Any write to a legal hold waits for removals in progress, and removals that start later wait for it
-- (apps/api/src/retention/holds.ts takes the same lock in shared mode). Works for hand-written SQL too.
CREATE FUNCTION "legal_hold_lock"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('magdurlar:legal-hold'));
  RETURN NULL;
END;
$$;

CREATE TRIGGER "legal_hold_lock" BEFORE INSERT OR UPDATE OR DELETE ON "legal_hold"
  FOR EACH STATEMENT EXECUTE FUNCTION "legal_hold_lock"();

COMMIT;

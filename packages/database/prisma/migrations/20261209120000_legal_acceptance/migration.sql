-- Additive: acceptance evidence for the Terms of Service (docs/phase6/POLICY-VERSIONING.md).
-- No existing row is touched and no row is created for existing accounts.

-- CreateTable
CREATE TABLE "legal_acceptance" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "termsVersion" TEXT NOT NULL,
    "adultDeclared" BOOLEAN NOT NULL,
    "privacyNoticeVersion" TEXT,
    "kvkkNoticeVersion" TEXT,
    "locale" TEXT NOT NULL,
    "context" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_acceptance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "legal_acceptance_userId_termsVersion_key" ON "legal_acceptance"("userId", "termsVersion");

-- AddForeignKey
ALTER TABLE "legal_acceptance" ADD CONSTRAINT "legal_acceptance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

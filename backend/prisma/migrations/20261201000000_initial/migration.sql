-- CreateEnum
CREATE TYPE "TriggerType" AS ENUM ('BID_RECEIVED', 'ANY_RANK_CHANGE', 'L1_CHANGE');

-- CreateEnum
CREATE TYPE "EventType" AS ENUM ('BID_SUBMITTED', 'TIME_EXTENDED');

-- CreateTable
CREATE TABLE "rfqs" (
    "id" UUID NOT NULL,
    "referenceId" VARCHAR(80) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "bidStartAt" TIMESTAMPTZ(3) NOT NULL,
    "originalCloseAt" TIMESTAMPTZ(3) NOT NULL,
    "currentCloseAt" TIMESTAMPTZ(3) NOT NULL,
    "forcedCloseAt" TIMESTAMPTZ(3) NOT NULL,
    "serviceDate" DATE NOT NULL,
    "triggerWindowMinutes" INTEGER NOT NULL,
    "extensionMinutes" INTEGER NOT NULL,
    "triggerType" "TriggerType" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rfqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "rfqId" UUID NOT NULL,
    "carrierName" VARCHAR(200) NOT NULL,
    "normalizedName" VARCHAR(200) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bids" (
    "id" UUID NOT NULL,
    "rfqId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "freightCharges" DECIMAL(18,2) NOT NULL,
    "originCharges" DECIMAL(18,2) NOT NULL,
    "destinationCharges" DECIMAL(18,2) NOT NULL,
    "totalPrice" DECIMAL(18,2) NOT NULL,
    "transitTimeDays" INTEGER NOT NULL,
    "validUntil" DATE NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" UUID NOT NULL,
    "rfqId" UUID NOT NULL,
    "bidId" UUID NOT NULL,
    "eventType" "EventType" NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "previousCloseAt" TIMESTAMPTZ(3),
    "newCloseAt" TIMESTAMPTZ(3),

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rfqs_referenceId_key" ON "rfqs"("referenceId");

-- CreateIndex
CREATE INDEX "rfqs_createdAt_idx" ON "rfqs"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_rfqId_normalizedName_key" ON "suppliers"("rfqId", "normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_id_rfqId_key" ON "suppliers"("id", "rfqId");

-- CreateIndex
CREATE INDEX "bids_rfqId_submittedAt_id_idx" ON "bids"("rfqId", "submittedAt", "id");

-- CreateIndex
CREATE INDEX "bids_supplierId_submittedAt_idx" ON "bids"("supplierId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "bids_id_rfqId_key" ON "bids"("id", "rfqId");

-- CreateIndex
CREATE INDEX "activity_logs_rfqId_occurredAt_idx" ON "activity_logs"("rfqId", "occurredAt");

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "rfqs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "rfqs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_supplierId_rfqId_fkey" FOREIGN KEY ("supplierId", "rfqId") REFERENCES "suppliers"("id", "rfqId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "rfqs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_bidId_rfqId_fkey" FOREIGN KEY ("bidId", "rfqId") REFERENCES "bids"("id", "rfqId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce auction invariants even if a write bypasses the API.
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_timeline_check" CHECK (
  "bidStartAt" < "originalCloseAt" AND "originalCloseAt" < "forcedCloseAt"
  AND "currentCloseAt" >= "originalCloseAt" AND "currentCloseAt" <= "forcedCloseAt"
);
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_minutes_check" CHECK (
  "triggerWindowMinutes" > 0 AND "extensionMinutes" > 0
);
ALTER TABLE "bids" ADD CONSTRAINT "bids_charges_check" CHECK (
  "freightCharges" >= 0 AND "originCharges" >= 0 AND "destinationCharges" >= 0
  AND "totalPrice" > 0
  AND "totalPrice" = "freightCharges" + "originCharges" + "destinationCharges"
);
ALTER TABLE "bids" ADD CONSTRAINT "bids_transit_check" CHECK ("transitTimeDays" > 0);
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_extension_check" CHECK (
  ("eventType" = 'BID_SUBMITTED' AND "previousCloseAt" IS NULL AND "newCloseAt" IS NULL)
  OR ("eventType" = 'TIME_EXTENDED' AND "previousCloseAt" IS NOT NULL
      AND "newCloseAt" IS NOT NULL AND "newCloseAt" > "previousCloseAt")
);

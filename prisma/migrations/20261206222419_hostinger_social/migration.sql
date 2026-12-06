-- AlterTable
ALTER TABLE "AgentSettings" ADD COLUMN     "discoveryChannels" TEXT[] DEFAULT ARRAY['web', 'linkedin', 'reddit', 'facebook', 'instagram']::TEXT[],
ADD COLUMN     "upworkEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "upworkKeywords" TEXT[] DEFAULT ARRAY['Meta ads', 'Facebook ads', 'Google Ads', 'social media manager', 'performance marketing', 'product photography', 'brand identity']::TEXT[],
ADD COLUMN     "whatsappNumber" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "researchNotes" TEXT,
ADD COLUMN     "researchUrls" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "Opportunity" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "budget" TEXT,
    "postedAt" TEXT,
    "fitScore" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Opportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobState" (
    "name" TEXT NOT NULL,
    "lastRunAt" TIMESTAMP(3) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "JobState_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE UNIQUE INDEX "Opportunity_url_key" ON "Opportunity"("url");

-- CreateIndex
CREATE INDEX "Opportunity_status_createdAt_idx" ON "Opportunity"("status", "createdAt");

-- Additive setup for an existing database; no existing tables are changed.
CREATE TABLE IF NOT EXISTS "api_key_quota" (
  "routerKeyId" TEXT NOT NULL,
  "tokenLimit" BIGINT,
  "usedTokens" BIGINT NOT NULL DEFAULT 0,
  "isBlocked" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "api_key_quota_pkey" PRIMARY KEY ("routerKeyId"),
  CONSTRAINT "api_key_quota_limit_nonnegative" CHECK ("tokenLimit" IS NULL OR "tokenLimit" >= 0),
  CONSTRAINT "api_key_quota_used_nonnegative" CHECK ("usedTokens" >= 0)
);

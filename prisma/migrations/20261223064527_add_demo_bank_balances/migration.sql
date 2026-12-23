-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Organization" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "inviteCode" TEXT NOT NULL,
    "taxIdLast4" TEXT,
    "defaultCurrency" TEXT NOT NULL DEFAULT 'USD',
    "defaultPlatformFeeBps" INTEGER NOT NULL DEFAULT 0,
    "externalCustomerRef" TEXT,
    "demoBankBalanceCents" INTEGER NOT NULL DEFAULT 500000,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Organization" ("createdAt", "defaultCurrency", "defaultPlatformFeeBps", "externalCustomerRef", "id", "inviteCode", "name", "slug", "status", "taxIdLast4", "updatedAt") SELECT "createdAt", "defaultCurrency", "defaultPlatformFeeBps", "externalCustomerRef", "id", "inviteCode", "name", "slug", "status", "taxIdLast4", "updatedAt" FROM "Organization";
DROP TABLE "Organization";
ALTER TABLE "new_Organization" RENAME TO "Organization";
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");
CREATE UNIQUE INDEX "Organization_inviteCode_key" ON "Organization"("inviteCode");
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "vehicleInfo" TEXT,
    "platformRole" TEXT NOT NULL DEFAULT 'USER',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "demoBankBalanceCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_User" ("createdAt", "email", "fullName", "id", "passwordHash", "phone", "platformRole", "status", "updatedAt", "vehicleInfo") SELECT "createdAt", "email", "fullName", "id", "passwordHash", "phone", "platformRole", "status", "updatedAt", "vehicleInfo" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "User_platformRole_idx" ON "User"("platformRole");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

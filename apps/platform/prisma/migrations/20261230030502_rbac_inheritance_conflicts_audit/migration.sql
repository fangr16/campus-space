-- CreateTable
CREATE TABLE "role_inherits" (
    "roleId" TEXT NOT NULL,
    "juniorId" TEXT NOT NULL,

    CONSTRAINT "role_inherits_pkey" PRIMARY KEY ("roleId","juniorId")
);

-- CreateTable
CREATE TABLE "role_conflicts" (
    "roleAId" TEXT NOT NULL,
    "roleBId" TEXT NOT NULL,

    CONSTRAINT "role_conflicts_pkey" PRIMARY KEY ("roleAId","roleBId")
);

-- CreateTable
CREATE TABLE "permission_audit" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "detail" JSONB NOT NULL,

    CONSTRAINT "permission_audit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "role_inherits_juniorId_idx" ON "role_inherits"("juniorId");

-- CreateIndex
CREATE INDEX "role_conflicts_roleBId_idx" ON "role_conflicts"("roleBId");

-- CreateIndex
CREATE INDEX "permission_audit_at_idx" ON "permission_audit"("at");

-- AddForeignKey
ALTER TABLE "role_inherits" ADD CONSTRAINT "role_inherits_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_inherits" ADD CONSTRAINT "role_inherits_juniorId_fkey" FOREIGN KEY ("juniorId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_conflicts" ADD CONSTRAINT "role_conflicts_roleAId_fkey" FOREIGN KEY ("roleAId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_conflicts" ADD CONSTRAINT "role_conflicts_roleBId_fkey" FOREIGN KEY ("roleBId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

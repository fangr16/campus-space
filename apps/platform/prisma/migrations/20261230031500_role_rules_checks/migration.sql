-- TASK-088: a conflict is stored once per pair in a fixed order, and no role inherits itself.
ALTER TABLE "role_conflicts" ADD CONSTRAINT "role_conflicts_ordered" CHECK ("roleAId" < "roleBId");
ALTER TABLE "role_inherits" ADD CONSTRAINT "role_inherits_not_self" CHECK ("roleId" <> "juniorId");

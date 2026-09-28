-- Preserve existing role access while splitting Meetings, Task Pipeline, and
-- Sales AI tools into independently configurable permission modules.

INSERT INTO "Permission" (
  "id", "code", "name", "description", "module", "action", "createdAt", "updatedAt"
)
VALUES
  (gen_random_uuid()::text, 'task_pipeline.view', 'View Task Pipeline', 'View the task pipeline board', 'task_pipeline', 'view', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'task_pipeline.create', 'Create Pipeline Tasks', 'Create tasks from the pipeline board', 'task_pipeline', 'create', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'task_pipeline.update', 'Update Task Pipeline', 'Move or update tasks on the pipeline board', 'task_pipeline', 'update', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'task_pipeline.delete', 'Delete Pipeline Tasks', 'Remove tasks from the pipeline board', 'task_pipeline', 'delete', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'meetings.view', 'View Meetings', 'View meetings independently from calendar access', 'meetings', 'view', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'meetings.create', 'Create Meetings', 'Schedule new meetings', 'meetings', 'create', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'meetings.update', 'Update Meetings', 'Edit or complete meetings', 'meetings', 'update', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'meetings.delete', 'Delete Meetings', 'Cancel or remove meetings', 'meetings', 'delete', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'sales_assistant.view', 'View Sales Assistant', 'Use the AI sales assistant', 'sales_assistant', 'view', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'email_generator.view', 'View Email Generator', 'Use the AI email generator', 'email_generator', 'view', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'lead_scoring.view', 'View Lead Scoring', 'Use AI lead scoring', 'lead_scoring', 'view', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'deal_insights.view', 'View Deal Insights', 'Use AI deal insights', 'deal_insights', 'view', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

WITH permission_map(source_code, target_code) AS (
  VALUES
    ('tasks.view', 'task_pipeline.view'),
    ('tasks.create', 'task_pipeline.create'),
    ('tasks.update', 'task_pipeline.update'),
    ('tasks.delete', 'task_pipeline.delete'),
    ('calendar.view', 'meetings.view'),
    ('calendar.create', 'meetings.create'),
    ('calendar.update', 'meetings.update'),
    ('calendar.delete', 'meetings.delete'),
    ('analytics.view', 'sales_assistant.view'),
    ('automation.view', 'sales_assistant.view'),
    ('emails.view', 'email_generator.view'),
    ('automation.view', 'email_generator.view'),
    ('leads.view', 'lead_scoring.view'),
    ('analytics.view', 'lead_scoring.view'),
    ('projects.view', 'deal_insights.view'),
    ('analytics.view', 'deal_insights.view')
)
INSERT INTO "RolePermission" (
  "id", "roleId", "permissionId", "constraints", "createdAt"
)
SELECT
  gen_random_uuid()::text,
  existing_assignment."roleId",
  target_permission."id",
  existing_assignment."constraints",
  CURRENT_TIMESTAMP
FROM permission_map
JOIN "Permission" source_permission
  ON source_permission."code" = permission_map.source_code
JOIN "Permission" target_permission
  ON target_permission."code" = permission_map.target_code
JOIN "RolePermission" existing_assignment
  ON existing_assignment."permissionId" = source_permission."id"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

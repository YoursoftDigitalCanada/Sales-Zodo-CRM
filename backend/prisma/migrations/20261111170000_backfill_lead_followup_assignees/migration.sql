UPDATE "Task" AS task
SET "assignedToId" = lead."assignedToId",
    "updatedAt" = CURRENT_TIMESTAMP
FROM "Lead" AS lead
WHERE task."tenantId" = lead."tenantId"
  AND task."leadId" = lead.id
  AND task."parentTaskId" IS NULL
  AND task."referenceDoctype" = 'Lead'
  AND task."referenceDocname" = lead.id
  AND task.title LIKE 'Follow up new lead%'
  AND task.status NOT IN ('DONE', 'COMPLETED', 'CANCELLED')
  AND task."assignedToId" IS NULL
  AND lead."assignedToId" IS NOT NULL;

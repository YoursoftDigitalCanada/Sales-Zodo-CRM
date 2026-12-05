import express, { Router } from 'express';
import { z } from 'zod';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { rateLimiter } from '../../common/middleware/rateLimiter.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { websiteAnalyticsController } from './website-analytics.controller';

const idSchema = z.object({ params: z.object({ id: z.string().uuid() }) }).passthrough();
const runIdSchema = z.object({ params: z.object({ runId: z.string().uuid() }) }).passthrough();
const sessionIdSchema = z.object({ params: z.object({ sessionId: z.string().uuid() }) }).passthrough();
const tagIdSchema = z.object({ params: z.object({ id: z.string().uuid(), tagId: z.string().uuid() }) }).passthrough();
const bodySchema = z.object({ body: z.object({}).passthrough() }).passthrough();

export const websiteAnalyticsPublicRoutes = Router();

// The tracker sends its last messages with navigator.sendBeacon as text/plain
// (a JSON beacon would need a credentialed CORS preflight), so read those
// bodies as JSON here.
websiteAnalyticsPublicRoutes.use(express.text({ type: 'text/plain', limit: '10mb' }), (req, _res, next) => {
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      req.body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      req.body = {};
    }
  }
  next();
});

websiteAnalyticsPublicRoutes.get('/tracker.js', websiteAnalyticsController.tracker.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.get('/vendor/rrweb-record.js', websiteAnalyticsController.vendorRecorder.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.get('/shared-recordings/:shareToken', websiteAnalyticsController.getSharedRecording.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.get('/shared-recordings/:shareToken/chunks', websiteAnalyticsController.getSharedRecordingChunks.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.post('/session/start', rateLimiter({ windowMs: 60 * 1000, max: 600 }), validate(bodySchema), websiteAnalyticsController.startSession.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.post('/session/end', rateLimiter({ windowMs: 60 * 1000, max: 600 }), validate(bodySchema), websiteAnalyticsController.endSession.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.post('/collect', rateLimiter({ windowMs: 60 * 1000, max: 1200 }), validate(bodySchema), websiteAnalyticsController.collect.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.post('/live/heartbeat', rateLimiter({ windowMs: 60 * 1000, max: 1200 }), validate(bodySchema), websiteAnalyticsController.liveHeartbeat.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.post('/live/event', rateLimiter({ windowMs: 60 * 1000, max: 1200 }), validate(bodySchema), websiteAnalyticsController.liveEvent.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.post('/recordings/start', rateLimiter({ windowMs: 60 * 1000, max: 300 }), validate(bodySchema), websiteAnalyticsController.startRecording.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.post('/recordings/chunk', rateLimiter({ windowMs: 60 * 1000, max: 900 }), validate(bodySchema), websiteAnalyticsController.uploadRecordingChunk.bind(websiteAnalyticsController));
websiteAnalyticsPublicRoutes.post('/recordings/end', rateLimiter({ windowMs: 60 * 1000, max: 300 }), validate(bodySchema), websiteAnalyticsController.endRecording.bind(websiteAnalyticsController));

const router = Router();

router.use(loadEmployee);

router.get('/sites', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listSites.bind(websiteAnalyticsController));
router.post('/sites', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_CREATE), validate(bodySchema), websiteAnalyticsController.createSite.bind(websiteAnalyticsController));
router.get('/sites/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getSite.bind(websiteAnalyticsController));
router.put('/sites/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.updateSite.bind(websiteAnalyticsController));
router.delete('/sites/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_DELETE), validate(idSchema), websiteAnalyticsController.deactivateSite.bind(websiteAnalyticsController));
router.get('/sites/:id/snippet', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getSnippet.bind(websiteAnalyticsController));
router.get('/segments', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listSegments.bind(websiteAnalyticsController));
router.post('/segments', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_CREATE), validate(bodySchema), websiteAnalyticsController.createSegment.bind(websiteAnalyticsController));
router.get('/segments/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getSegment.bind(websiteAnalyticsController));
router.put('/segments/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.updateSegment.bind(websiteAnalyticsController));
router.delete('/segments/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_DELETE), validate(idSchema), websiteAnalyticsController.deleteSegment.bind(websiteAnalyticsController));
router.get('/filter-options', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.getFilterOptions.bind(websiteAnalyticsController));
router.get('/funnels', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listFunnels.bind(websiteAnalyticsController));
router.post('/funnels', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_CREATE), validate(bodySchema), websiteAnalyticsController.createFunnel.bind(websiteAnalyticsController));
router.get('/funnels/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getFunnel.bind(websiteAnalyticsController));
router.put('/funnels/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.updateFunnel.bind(websiteAnalyticsController));
router.delete('/funnels/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_DELETE), validate(idSchema), websiteAnalyticsController.deleteFunnel.bind(websiteAnalyticsController));
router.post('/funnels/:id/run', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.runFunnel.bind(websiteAnalyticsController));
router.get('/funnels/:id/runs', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.listFunnelRuns.bind(websiteAnalyticsController));
router.get('/funnel-runs/:runId', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(runIdSchema), websiteAnalyticsController.getFunnelRun.bind(websiteAnalyticsController));
router.get('/funnel-runs/:runId/sessions', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(runIdSchema), websiteAnalyticsController.listFunnelRunSessions.bind(websiteAnalyticsController));
router.post('/journeys/analyze', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(bodySchema), websiteAnalyticsController.analyzeJourneys.bind(websiteAnalyticsController));
router.get('/journeys/paths', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listJourneyPaths.bind(websiteAnalyticsController));
router.get('/journeys/aggregates', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listJourneyAggregates.bind(websiteAnalyticsController));
router.get('/journeys/paths/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getJourneyPath.bind(websiteAnalyticsController));
router.get('/journeys/sessions/:sessionId', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(sessionIdSchema), websiteAnalyticsController.getSessionJourney.bind(websiteAnalyticsController));
router.get('/ai/insights', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listAiInsights.bind(websiteAnalyticsController));
router.post('/ai/insights/generate', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(bodySchema), websiteAnalyticsController.generateAiInsight.bind(websiteAnalyticsController));
router.get('/ai/insights/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getAiInsight.bind(websiteAnalyticsController));
router.patch('/ai/insights/:id/status', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.updateAiInsightStatus.bind(websiteAnalyticsController));
router.post('/ai/sessions/:sessionId/summary', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(sessionIdSchema), websiteAnalyticsController.summarizeAiSession.bind(websiteAnalyticsController));
router.post('/ai/recordings/:recordingId/summary', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(z.object({ params: z.object({ recordingId: z.string().uuid() }) }).passthrough()), websiteAnalyticsController.summarizeAiRecording.bind(websiteAnalyticsController));
router.get('/ai/conversations', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listAiConversations.bind(websiteAnalyticsController));
router.post('/ai/conversations', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(bodySchema), websiteAnalyticsController.createAiConversation.bind(websiteAnalyticsController));
router.get('/ai/conversations/:id/messages', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.listAiMessages.bind(websiteAnalyticsController));
router.post('/ai/conversations/:id/messages', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.createAiMessage.bind(websiteAnalyticsController));
router.get('/integrations', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listIntegrations.bind(websiteAnalyticsController));
router.post('/integrations', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_CREATE), validate(bodySchema), websiteAnalyticsController.createIntegration.bind(websiteAnalyticsController));
router.get('/integrations/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getIntegration.bind(websiteAnalyticsController));
router.put('/integrations/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.updateIntegration.bind(websiteAnalyticsController));
router.delete('/integrations/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_DELETE), validate(idSchema), websiteAnalyticsController.deleteIntegration.bind(websiteAnalyticsController));
router.post('/integrations/:id/test', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), websiteAnalyticsController.testIntegration.bind(websiteAnalyticsController));
router.get('/integrations/:id/deliveries', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.listIntegrationDeliveries.bind(websiteAnalyticsController));
router.post('/privacy/export-visitor', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(bodySchema), websiteAnalyticsController.exportVisitor.bind(websiteAnalyticsController));
router.post('/privacy/delete-visitor', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(bodySchema), websiteAnalyticsController.deleteVisitor.bind(websiteAnalyticsController));
router.post('/privacy/delete-session/:sessionId', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(sessionIdSchema), websiteAnalyticsController.deleteSessionPrivacy.bind(websiteAnalyticsController));
router.post('/privacy/anonymize-session/:sessionId', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(sessionIdSchema), websiteAnalyticsController.anonymizeSession.bind(websiteAnalyticsController));
router.get('/privacy/retention-preview', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.retentionPreview.bind(websiteAnalyticsController));
router.post('/privacy/run-retention-cleanup', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(bodySchema), websiteAnalyticsController.runRetentionCleanup.bind(websiteAnalyticsController));
router.get('/reports/overview', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.reportOverview.bind(websiteAnalyticsController));
router.get('/reports/pages', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.reportPages.bind(websiteAnalyticsController));
router.get('/reports/acquisition', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.reportAcquisition.bind(websiteAnalyticsController));
router.get('/reports/behavior', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.reportBehavior.bind(websiteAnalyticsController));
router.get('/reports/technical', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.reportTechnical.bind(websiteAnalyticsController));
router.get('/reports/conversions', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.reportConversions.bind(websiteAnalyticsController));
router.get('/admin/storage-usage', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.storageUsage.bind(websiteAnalyticsController));
router.get('/admin/ingestion-health', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.ingestionHealth.bind(websiteAnalyticsController));
router.post('/admin/reprocess-session/:sessionId', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(sessionIdSchema), websiteAnalyticsController.reprocessSession.bind(websiteAnalyticsController));
router.post('/admin/rebuild-heatmap/:snapshotId', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(z.object({ params: z.object({ snapshotId: z.string().uuid() }) }).passthrough()), websiteAnalyticsController.rebuildHeatmap.bind(websiteAnalyticsController));
router.post('/admin/recalculate-funnel/:runId', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(runIdSchema), websiteAnalyticsController.recalculateFunnel.bind(websiteAnalyticsController));
router.get('/live/overview', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.getLiveOverview.bind(websiteAnalyticsController));
router.get('/live/sessions', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listLiveSessions.bind(websiteAnalyticsController));
router.get('/live/stream', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.liveStream.bind(websiteAnalyticsController));
router.get('/sessions', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listSessions.bind(websiteAnalyticsController));
router.get('/sessions/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getSession.bind(websiteAnalyticsController));
router.get('/sessions/:id/tags', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.listSessionTags.bind(websiteAnalyticsController));
router.post('/sessions/:id/tags', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.createSessionTag.bind(websiteAnalyticsController));
router.delete('/sessions/:id/tags/:tagId', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(tagIdSchema), websiteAnalyticsController.deleteSessionTag.bind(websiteAnalyticsController));
router.get('/visitors/:id/identity', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getVisitorIdentity.bind(websiteAnalyticsController));
router.put('/visitors/:id/identity', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.updateVisitorIdentity.bind(websiteAnalyticsController));
router.get('/events', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listEvents.bind(websiteAnalyticsController));
router.get('/heatmaps', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listHeatmaps.bind(websiteAnalyticsController));
router.post('/heatmaps/snapshots', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_CREATE), validate(bodySchema), websiteAnalyticsController.createHeatmapSnapshot.bind(websiteAnalyticsController));
router.get('/heatmaps/snapshots/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getHeatmapSnapshot.bind(websiteAnalyticsController));
router.get('/heatmaps/snapshots/:id/points', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getHeatmapPoints.bind(websiteAnalyticsController));
router.delete('/heatmaps/snapshots/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_DELETE), validate(idSchema), websiteAnalyticsController.deleteHeatmapSnapshot.bind(websiteAnalyticsController));
router.get('/behavior/signals', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listBehaviorSignals.bind(websiteAnalyticsController));
router.get('/behavior/signals/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getBehaviorSignal.bind(websiteAnalyticsController));
router.get('/behavior/issues', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listBehaviorIssues.bind(websiteAnalyticsController));
router.get('/behavior/issues/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getBehaviorIssue.bind(websiteAnalyticsController));
router.patch('/behavior/issues/:id/status', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.updateBehaviorIssueStatus.bind(websiteAnalyticsController));
router.post('/behavior/sessions/:sessionId/analyze', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(sessionIdSchema), websiteAnalyticsController.analyzeSession.bind(websiteAnalyticsController));
router.get('/recordings', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), websiteAnalyticsController.listRecordings.bind(websiteAnalyticsController));
router.get('/recordings/:id', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getRecording.bind(websiteAnalyticsController));
router.get('/recordings/:id/chunks', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW), validate(idSchema), websiteAnalyticsController.getRecordingChunks.bind(websiteAnalyticsController));
router.patch('/recordings/:id/favorite', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.setRecordingFavorite.bind(websiteAnalyticsController));
router.patch('/recordings/:id/labels', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), validate(bodySchema), websiteAnalyticsController.setRecordingLabels.bind(websiteAnalyticsController));
router.post('/recordings/:id/share', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), websiteAnalyticsController.enableRecordingShare.bind(websiteAnalyticsController));
router.delete('/recordings/:id/share', requirePermission(PERMISSIONS.WEBSITE_ANALYTICS_UPDATE), validate(idSchema), websiteAnalyticsController.disableRecordingShare.bind(websiteAnalyticsController));

export default router;

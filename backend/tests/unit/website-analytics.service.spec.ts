import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { runInNewContext } from 'vm';

jest.mock('../../src/config/database', () => ({
  prisma: {
    websiteAnalyticsSite: {
      findMany: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    websiteVisitor: {
      count: jest.fn(),
      findFirst: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    websiteSession: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
    },
    websiteEvent: {
      count: jest.fn(),
      findMany: jest.fn(),
      createMany: jest.fn(),
    },
    websiteRecording: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    websiteRecordingChunk: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      aggregate: jest.fn(),
    },
    websiteHeatmapSnapshot: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    websiteHeatmapPoint: {
      findMany: jest.fn(),
      createMany: jest.fn(),
    },
    websiteBehaviorSignal: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    websiteIssueGroup: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    websiteAnalyticsSegment: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    websiteSessionTag: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
    websiteVisitorIdentity: {
      upsert: jest.fn(),
    },
    websiteFunnel: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    websiteFunnelRun: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    websiteJourneyPath: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    websitePathAggregate: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    websiteAiInsight: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    websiteAiConversation: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    websiteAiMessage: {
      findMany: jest.fn(),
      create: jest.fn(),
    },
    websiteLiveSessionState: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    websiteAnalyticsIntegration: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    websiteAnalyticsWebhookDelivery: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
  },
}));

const previousRecordingStoragePath = process.env.RECORDING_STORAGE_PATH;
const recordingStoragePath = mkdtempSync(join(tmpdir(), 'ys-recording-tests-'));
process.env.RECORDING_STORAGE_PATH = recordingStoragePath;

jest.mock('../../src/modules/copilot/llm-adapter.service', () => ({
  llmAdapterService: {
    isAvailable: jest.fn(() => true),
    generate: jest.fn(async () => ({
      text: JSON.stringify({
        title: 'AI Insight',
        summary: 'Evidence-based summary',
        severity: 'MEDIUM',
        confidence: 0.82,
        recommendations: ['Review high-friction pages'],
      }),
      model: 'mock',
      tokensUsed: 20,
    })),
  },
}));

import { prisma } from '../../src/config/database';
import { llmAdapterService } from '../../src/modules/copilot/llm-adapter.service';
import { websiteAnalyticsLiveBroadcaster } from '../../src/modules/website-analytics/live-broadcaster.service';
import { websiteAnalyticsService } from '../../src/modules/website-analytics/website-analytics.service';
import { recordingStorageService } from '../../src/modules/website-analytics/recording-storage.service';

const db = prisma as any;

describe('WebsiteAnalyticsService', () => {
  afterAll(() => {
    rmSync(recordingStoragePath, { recursive: true, force: true });
    if (previousRecordingStoragePath === undefined) delete process.env.RECORDING_STORAGE_PATH;
    else process.env.RECORDING_STORAGE_PATH = previousRecordingStoragePath;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    db.websiteSession.count.mockResolvedValue(0);
    db.websiteVisitor.count.mockResolvedValue(0);
    db.websiteEvent.count.mockResolvedValue(0);
    db.websiteSession.aggregate.mockResolvedValue({ _avg: { durationMs: 0 } });
    db.websiteRecordingChunk.aggregate.mockResolvedValue({ _sum: { eventCount: 0, sizeBytes: 0 } });
    db.websiteHeatmapSnapshot.findMany.mockResolvedValue([]);
    db.websiteHeatmapPoint.createMany.mockResolvedValue({ count: 0 });
    db.websiteBehaviorSignal.findMany.mockResolvedValue([]);
    db.websiteBehaviorSignal.findFirst.mockResolvedValue(null);
    db.websiteBehaviorSignal.create.mockImplementation(async ({ data }: any) => ({ id: `signal-${data.type}`, ...data }));
    db.websiteBehaviorSignal.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteIssueGroup.findMany.mockResolvedValue([]);
    db.websiteIssueGroup.findFirst.mockResolvedValue(null);
    db.websiteIssueGroup.upsert.mockImplementation(async ({ create, update }: any) => ({ id: 'issue-1', ...create, ...update }));
    db.websiteIssueGroup.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteAnalyticsSegment.findMany.mockResolvedValue([]);
    db.websiteAnalyticsSegment.findFirst.mockResolvedValue(null);
    db.websiteAnalyticsSegment.create.mockImplementation(async ({ data }: any) => ({ id: 'segment-1', ...data }));
    db.websiteAnalyticsSegment.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteAnalyticsSegment.updateMany.mockResolvedValue({ count: 0 });
    db.websiteAnalyticsSegment.delete.mockResolvedValue({});
    db.websiteSessionTag.findMany.mockResolvedValue([]);
    db.websiteSessionTag.findFirst.mockResolvedValue(null);
    db.websiteSessionTag.create.mockImplementation(async ({ data }: any) => ({ id: 'tag-1', ...data }));
    db.websiteSessionTag.delete.mockResolvedValue({});
    db.websiteVisitor.findFirst.mockResolvedValue(null);
    db.websiteVisitorIdentity.upsert.mockImplementation(async ({ create, update }: any) => ({ id: 'identity-1', ...create, ...update }));
    db.websiteFunnel.findMany.mockResolvedValue([]);
    db.websiteFunnel.findFirst.mockResolvedValue(null);
    db.websiteFunnel.create.mockImplementation(async ({ data }: any) => ({ id: 'funnel-1', ...data }));
    db.websiteFunnel.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteFunnel.delete.mockResolvedValue({});
    db.websiteFunnelRun.findMany.mockResolvedValue([]);
    db.websiteFunnelRun.findFirst.mockResolvedValue(null);
    db.websiteFunnelRun.create.mockImplementation(async ({ data }: any) => ({ id: 'run-1', ...data }));
    db.websiteFunnelRun.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteJourneyPath.findMany.mockResolvedValue([]);
    db.websiteJourneyPath.findFirst.mockResolvedValue(null);
    db.websiteJourneyPath.create.mockImplementation(async ({ data }: any) => ({ id: 'journey-1', ...data }));
    db.websiteJourneyPath.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websitePathAggregate.findMany.mockResolvedValue([]);
    db.websitePathAggregate.findFirst.mockResolvedValue(null);
    db.websitePathAggregate.create.mockImplementation(async ({ data }: any) => ({ id: 'aggregate-1', ...data }));
    db.websitePathAggregate.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteAiInsight.findMany.mockResolvedValue([]);
    db.websiteAiInsight.findFirst.mockResolvedValue(null);
    db.websiteAiInsight.create.mockImplementation(async ({ data }: any) => ({ id: 'ai-insight-1', createdAt: new Date(), updatedAt: new Date(), ...data }));
    db.websiteAiInsight.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteAiConversation.findMany.mockResolvedValue([]);
    db.websiteAiConversation.findFirst.mockResolvedValue(null);
    db.websiteAiConversation.create.mockImplementation(async ({ data }: any) => ({ id: 'conversation-1', createdAt: new Date(), updatedAt: new Date(), ...data }));
    db.websiteAiConversation.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteAiMessage.findMany.mockResolvedValue([]);
    db.websiteAiMessage.create.mockImplementation(async ({ data }: any) => ({ id: `message-${data.role}`, createdAt: new Date(), ...data }));
    db.websiteLiveSessionState.findMany.mockResolvedValue([]);
    db.websiteLiveSessionState.upsert.mockImplementation(async ({ create, update }: any) => ({ id: 'live-1', ...create, ...update }));
    db.websiteLiveSessionState.update.mockImplementation(async ({ where, data }: any) => ({ id: 'live-1', ...where, ...data }));
    db.websiteAnalyticsIntegration.findMany.mockResolvedValue([]);
    db.websiteAnalyticsIntegration.findFirst.mockResolvedValue(null);
    db.websiteAnalyticsIntegration.create.mockImplementation(async ({ data }: any) => ({ id: 'integration-1', createdAt: new Date(), updatedAt: new Date(), ...data }));
    db.websiteAnalyticsIntegration.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteAnalyticsIntegration.delete.mockResolvedValue({});
    db.websiteAnalyticsWebhookDelivery.findMany.mockResolvedValue([]);
    db.websiteAnalyticsWebhookDelivery.create.mockImplementation(async ({ data }: any) => ({ id: 'delivery-1', createdAt: new Date(), updatedAt: new Date(), ...data }));
    db.websiteAnalyticsWebhookDelivery.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    db.websiteAnalyticsWebhookDelivery.count.mockResolvedValue(0);
    db.websiteEvent.deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteEvent.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteSession.deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteSession.delete = jest.fn().mockResolvedValue({});
    db.websiteBehaviorSignal.deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteSessionTag.deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteVisitorIdentity.findFirst = jest.fn().mockResolvedValue(null);
    db.websiteVisitorIdentity.deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteVisitor.delete = jest.fn().mockResolvedValue({});
    db.websiteRecording.deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteHeatmapSnapshot.deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteHeatmapPoint.deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    db.websiteRecording.aggregate = jest.fn().mockResolvedValue({ _sum: { sizeBytes: 0 } });
    db.websiteRecording.count.mockResolvedValue(0);
    db.websiteHeatmapSnapshot.count.mockResolvedValue(0);
    db.websiteIssueGroup.count.mockResolvedValue(0);
    (llmAdapterService.generate as jest.Mock).mockResolvedValue({
      text: JSON.stringify({
        title: 'AI Insight',
        summary: 'Evidence-based summary',
        severity: 'MEDIUM',
        confidence: 0.82,
        recommendations: ['Review high-friction pages'],
      }),
      model: 'mock',
      tokensUsed: 20,
    });
  });

  it('creates a site under the trusted tenant and ignores spoofed tenantId', async () => {
    db.websiteAnalyticsSite.create.mockResolvedValue({
      id: 'site-1',
      tenantId: 'tenant-real',
      name: 'Main Site',
      domain: 'example.com',
      trackingKey: 'ys_key',
      isActive: true,
      privacySettings: {},
    });

    const result = await websiteAnalyticsService.createSite('tenant-real', {
      tenantId: 'tenant-spoof',
      name: 'Main Site',
      domain: 'https://www.example.com/pricing',
    });

    expect(db.websiteAnalyticsSite.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-real',
        domain: 'example.com',
      }),
    }));
    expect(result.tenantId).toBe('tenant-real');
  });

  it('filters site/session/event reads by tenant', async () => {
    db.websiteAnalyticsSite.findMany.mockResolvedValue([]);
    db.websiteSession.findMany.mockResolvedValue([]);
    db.websiteEvent.findMany.mockResolvedValue([]);

    await websiteAnalyticsService.listSites('tenant-1');
    await websiteAnalyticsService.listSessions('tenant-1', { siteId: 'site-1' });
    await websiteAnalyticsService.listEvents('tenant-1', { sessionId: 'session-1' });

    expect(db.websiteAnalyticsSite.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1' } }));
    expect(db.websiteSession.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', siteId: 'site-1' } }));
    expect(db.websiteEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', sessionId: 'session-1' } }));
  });

  it('rejects public collect with an invalid tracking key', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue(null);

    await expect(websiteAnalyticsService.collect({
      trackingKey: 'missing-key',
      anonymousId: 'visitor-123',
      sessionKey: 'session-123',
      events: [{ type: 'page_view', url: 'https://example.com' }],
    })).rejects.toMatchObject({
      statusCode: 403,
      message: 'Unknown tracking key',
    });
  });

  it('rejects public tracking for inactive sites before writing sessions or events', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({
      id: 'site-1',
      tenantId: 'tenant-1',
      trackingKey: 'ys_key',
      isActive: false,
    });

    await expect(websiteAnalyticsService.collect({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-123',
      sessionKey: 'session-123',
      url: 'https://example.com',
      events: [{ type: 'page_view', url: 'https://example.com' }],
    })).rejects.toMatchObject({
      statusCode: 403,
      message: 'Tracking site is inactive',
    });

    expect(db.websiteVisitor.upsert).not.toHaveBeenCalled();
    expect(db.websiteSession.create).not.toHaveBeenCalled();
    expect(db.websiteEvent.createMany).not.toHaveBeenCalled();
  });

  it('public session start does not expose tenant id to browser clients', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({
      id: 'site-1',
      tenantId: 'tenant-1',
      trackingKey: 'ys_key',
      isActive: true,
      privacySettings: {},
    });
    db.websiteVisitor.upsert.mockResolvedValue({ id: 'visitor-1' });
    db.websiteSession.findUnique.mockResolvedValue(null);
    db.websiteSession.create.mockResolvedValue({
      id: 'session-1',
      tenantId: 'tenant-1',
      siteId: 'site-1',
      visitorId: 'visitor-1',
      sessionKey: 'session-123',
    });

    const result = await websiteAnalyticsService.startSession({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-123',
      sessionKey: 'session-123',
      url: 'https://example.com',
    });

    expect(result).toMatchObject({
      siteId: 'site-1',
      visitorId: 'visitor-1',
      sessionId: 'session-1',
      sessionKey: 'session-123',
    });
    expect(result).not.toHaveProperty('tenantId');
  });

  it('public APIs respect Do Not Track when enabled in privacy settings', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({
      id: 'site-1',
      tenantId: 'tenant-1',
      trackingKey: 'ys_key',
      isActive: true,
      privacySettings: { respectDoNotTrack: true },
    });

    await expect(websiteAnalyticsService.startSession({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-123',
      sessionKey: 'session-123',
      url: 'https://example.com',
    }, { dnt: '1' })).rejects.toMatchObject({
      statusCode: 403,
      message: 'Do Not Track is enabled for this visitor',
    });

    expect(db.websiteVisitor.upsert).not.toHaveBeenCalled();
    expect(db.websiteSession.create).not.toHaveBeenCalled();
  });

  it('public collect creates/updates visitor, session, and events for the site tenant', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({
      id: 'site-1',
      tenantId: 'tenant-1',
      trackingKey: 'ys_key',
      isActive: true,
    });
    db.websiteVisitor.upsert.mockResolvedValue({ id: 'visitor-1' });
    db.websiteSession.create.mockResolvedValue({ id: 'session-1', hasJsError: false });
    db.websiteSession.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'session-1', siteId: 'site-1', visitorId: 'visitor-1', hasJsError: false });
    db.websiteEvent.createMany.mockResolvedValue({ count: 2 });
    db.websiteSession.update.mockResolvedValue({});
    db.websiteVisitor.update.mockResolvedValue({});

    const result = await websiteAnalyticsService.collect({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-123',
      sessionKey: 'session-123',
      url: 'https://example.com',
      events: [
        { type: 'page_view', url: 'https://example.com', path: '/' },
        { type: 'click', url: 'https://example.com', x: 10, y: 20, payload: { element: { tagName: 'button' } } },
      ],
    });

    expect(db.websiteVisitor.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', anonymousId: 'visitor-123' }),
    }));
    expect(db.websiteSession.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1' }),
    }));
    expect(db.websiteEvent.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', type: 'page_view' }),
        expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', type: 'click' }),
      ]),
    });
    expect(result.accepted).toBe(2);
  });

  it('recording start creates a tenant-scoped recording', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true, privacySettings: { recordingsEnabled: true } });
    db.websiteSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', sessionKey: 'session-123' });
    db.websiteRecording.findFirst.mockResolvedValue(null);
    db.websiteRecording.create.mockResolvedValue({ id: 'recording-1', tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', status: 'RECORDING' });

    await websiteAnalyticsService.startRecording({ trackingKey: 'ys_key', sessionKey: 'session-123' });

    expect(db.websiteRecording.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', visitorId: 'visitor-1', status: 'RECORDING' }),
    });
  });

  it('chunk upload rejects invalid trackingKey', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue(null);

    await expect(websiteAnalyticsService.uploadRecordingChunk({
      trackingKey: 'bad',
      sessionKey: 'session-123',
      sequence: 1,
      events: [{ type: 2 }],
    })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('chunk upload rejects a session from another site', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteSession.findFirst.mockResolvedValue(null);

    await expect(websiteAnalyticsService.uploadRecordingChunk({
      trackingKey: 'ys_key',
      sessionKey: 'session-other',
      sequence: 1,
      events: [{ type: 2 }],
    })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('chunk upload writes gzipped file and metadata row', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', sessionKey: 'session-123' });
    db.websiteRecording.findFirst.mockResolvedValue({ id: 'recording-1', tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', eventCount: 0 });
    db.websiteRecordingChunk.upsert.mockResolvedValue({ id: 'chunk-1' });
    db.websiteRecordingChunk.aggregate.mockResolvedValue({ _sum: { eventCount: 1, sizeBytes: 80 } });
    db.websiteRecording.update.mockResolvedValue({});

    const result = await websiteAnalyticsService.uploadRecordingChunk({
      trackingKey: 'ys_key',
      sessionKey: 'session-123',
      sequence: 1,
      events: [{ type: 2, data: { href: 'https://example.com' } }],
    });

    expect(db.websiteRecordingChunk.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ tenantId: 'tenant-1', recordingId: 'recording-1', sessionId: 'session-1', sequence: 1, storagePath: expect.stringMatching(/chunk-000001\.json\.gz$/) }),
    }));
    const storagePath = db.websiteRecordingChunk.upsert.mock.calls[0][0].create.storagePath;
    await expect(recordingStorageService.readChunk(storagePath)).resolves.toHaveLength(1);
    expect(result.accepted).toBe(1);
  });

  it('protected recordings list only returns current tenant recordings', async () => {
    db.websiteRecording.findMany.mockResolvedValue([]);
    await websiteAnalyticsService.listRecordings('tenant-1', { siteId: 'site-1', isFavorite: 'true' });
    expect(db.websiteRecording.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', isFavorite: true }),
    }));
  });

  it('chunks endpoint cannot read another tenant recording', async () => {
    db.websiteRecording.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.getRecordingChunks('recording-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteRecording.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'recording-1', tenantId: 'tenant-2' } }));
  });

  it('favorite and labels cannot mutate another tenant recording', async () => {
    db.websiteRecording.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.setRecordingFavorite('recording-1', 'tenant-2', { isFavorite: true })).rejects.toMatchObject({ statusCode: 404 });
    await expect(websiteAnalyticsService.setRecordingLabels('recording-1', 'tenant-2', { labels: ['Hot'] })).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteRecording.update).not.toHaveBeenCalled();
  });

  it('share token works only when enabled', async () => {
    db.websiteRecording.findFirst.mockResolvedValueOnce({
      id: 'recording-1',
      tenantId: 'tenant-private',
      shareEnabled: true,
      shareToken: 'token-1',
      metadata: { internal: true },
      visitorId: 'visitor-private',
      status: 'COMPLETED',
      eventCount: 12,
      durationMs: 4500,
      site: { id: 'site-private', name: 'QA-20260928-agent2-Site', domain: 'private.example.com' },
      session: { browser: 'Chrome', device: 'Desktop' },
    });
    const shared = await websiteAnalyticsService.getSharedRecording('token-1');
    expect(shared).toMatchObject({
      id: 'recording-1',
      site: { name: 'QA-20260928-agent2-Site' },
      session: { browser: 'Chrome' },
    });
    expect(shared).not.toHaveProperty('tenantId');
    expect(shared).not.toHaveProperty('shareToken');
    expect(shared).not.toHaveProperty('metadata');
    expect(shared).not.toHaveProperty('visitorId');
    expect(shared.site).not.toHaveProperty('id');
    expect(shared.site).not.toHaveProperty('domain');
    db.websiteRecording.findFirst.mockResolvedValueOnce(null);
    await expect(websiteAnalyticsService.getSharedRecording('token-2')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('payload size limit is enforced for recording chunks', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', sessionKey: 'session-123' });
    db.websiteRecording.findFirst.mockResolvedValue({ id: 'recording-1', tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', eventCount: 0 });

    await expect(websiteAnalyticsService.uploadRecordingChunk({
      trackingKey: 'ys_key',
      sessionKey: 'session-123',
      sequence: 1,
      events: [{ type: 2, data: 'x'.repeat(recordingStorageService.maxChunkBytes) }],
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('accepts a full replay snapshot larger than the ordinary chunk limit', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', sessionKey: 'session-123' });
    db.websiteRecording.findFirst.mockResolvedValue({ id: 'recording-1', tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1' });
    db.websiteRecordingChunk.upsert.mockResolvedValue({ id: 'chunk-1' });
    db.websiteRecordingChunk.aggregate.mockResolvedValue({ _sum: { eventCount: 1, sizeBytes: 80 } });
    db.websiteRecording.update.mockResolvedValue({});

    const events = [{ type: 2, data: { node: { id: 1, textContent: 'x'.repeat(recordingStorageService.maxChunkBytes) } } }];
    const result = await websiteAnalyticsService.uploadRecordingChunk({
      trackingKey: 'ys_key', sessionKey: 'session-123', sequence: 1, events,
    });

    expect(result.accepted).toBe(1);
    const path = db.websiteRecordingChunk.upsert.mock.calls[0][0].create.storagePath;
    await expect(recordingStorageService.readChunk(path)).resolves.toEqual(events);
  });

  it('keeps the snapshot limit bounded and rejects an invalid sequence', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', sessionKey: 'session-123' });
    db.websiteRecording.findFirst.mockResolvedValue({ id: 'recording-1', tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1' });

    await expect(websiteAnalyticsService.uploadRecordingChunk({
      trackingKey: 'ys_key', sessionKey: 'session-123', sequence: 1,
      events: [{ type: 2, data: { node: { id: 1, textContent: 'x'.repeat(recordingStorageService.maxSnapshotChunkBytes) } } }],
    })).rejects.toMatchObject({ statusCode: 400 });
    await expect(websiteAnalyticsService.uploadRecordingChunk({
      trackingKey: 'ys_key', sessionKey: 'session-123', sequence: 'invalid', events: [{ type: 2 }],
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(db.websiteRecordingChunk.upsert).not.toHaveBeenCalled();
  });

  it('retries a rejected first snapshot without losing events or advancing its sequence', async () => {
    const timers = new Map<number, { callback: () => void; delay: number }>();
    const chunkRequests: Array<{ sequence: number; events: Array<{ type: number }> }> = [];
    let nextTimer = 0;
    let emit: (event: { type: number; data?: unknown; timestamp: number }) => void = () => {};
    let didRegisterRecorder = false;
    const fetch = jest.fn(async (url: string, options: { body: string }) => {
      if (url.endsWith('/recordings/chunk')) {
        chunkRequests.push(JSON.parse(options.body));
        return { ok: chunkRequests.length > 1, status: chunkRequests.length > 1 ? 201 : 503 };
      }
      const response = url.endsWith('/recordings/start')
        ? { data: { id: 'recording-1' } }
        : url.endsWith('/session/start') ? { data: { site: { privacySettings: { recordingsEnabled: true } } } } : {};
      return { ok: true, json: async () => response };
    });
    const store = () => {
      const values = new Map<string, string>();
      return { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
    };
    const window: any = { rrweb: { record: ({ emit: callback }: any) => { emit = callback; didRegisterRecorder = true; } } };
    const document = {
      currentScript: { src: 'https://example.com/api/v1/public/website-analytics/tracker.js', getAttribute: () => 'ys_key' },
      title: 'Test page', referrer: '', visibilityState: 'visible',
    };
    const script = websiteAnalyticsService.trackerScript();
    expect(script).toContain('recordingInFlight');
    expect(script).toContain('if(ev&&ev.type===2&&rseq===1)flushRecording(false)');
    runInNewContext(script, {
      window, document, navigator: { userAgent: 'Test browser' },
      location: { href: 'https://example.com/', pathname: '/' },
      localStorage: store(), sessionStorage: store(), fetch,
      history: { pushState() {}, replaceState() {} }, addEventListener() {},
      setInterval() {},
      setTimeout(callback: () => void, delay: number) { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; },
      clearTimeout(id: number) { timers.delete(id); },
      innerWidth: 1280, innerHeight: 800, scrollY: 0,
    });
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(expect.arrayContaining([
      expect.stringContaining('/recordings/start'),
    ]));
    expect(didRegisterRecorder).toBe(true);
    emit({ type: 4, data: {}, timestamp: 1 });
    emit({ type: 2, data: { node: { id: 1 } }, timestamp: 2 });
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
    expect(chunkRequests).toHaveLength(1);
    expect(chunkRequests[0]).toMatchObject({ sequence: 1, events: [{ type: 4 }, { type: 2 }] });

    const retry = [...timers.values()].find((timer) => timer.delay === 1000);
    expect(retry).toBeDefined();
    retry!.callback();
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
    expect(chunkRequests).toHaveLength(2);
    expect(chunkRequests[1]).toEqual(chunkRequests[0]);
  });

  describe('tracker on the visitor page', () => {
    const store = (initial: Record<string, string> = {}) => {
      const values = new Map<string, string>(Object.entries(initial));
      return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
    };
    const boot = (options: { sessionStart?: unknown; local?: Record<string, string>; queued?: unknown[][] } = {}) => {
      const listeners = new Map<string, Array<(event?: any) => void>>();
      const beacons: Array<{ url: string; type: string; body: Record<string, unknown> }> = [];
      const fetches: Array<{ url: string; body: Record<string, unknown> }> = [];
      const fetch = jest.fn(async (url: string, init: { body: string }) => {
        fetches.push({ url, body: JSON.parse(init.body) });
        const response = url.endsWith('/session/start') ? (options.sessionStart ?? { data: { site: { privacySettings: { recordingsEnabled: false } } } }) : {};
        return { ok: true, json: async () => response };
      });
      const blob = class { parts: string[]; type: string; constructor(parts: string[], init: { type: string }) { this.parts = parts; this.type = init.type; } };
      const navigator = { userAgent: 'Test browser', sendBeacon: (url: string, data: any) => { beacons.push({ url, type: data.type, body: JSON.parse(data.parts.join('')) }); return true; } };
      const window: any = options.queued ? { ysAnalytics: { q: options.queued } } : {};
      runInNewContext(websiteAnalyticsService.trackerScript(), {
        window, navigator, fetch, Blob: blob,
        document: { currentScript: { src: 'https://api.example.com/api/v1/public/website-analytics/tracker.js', getAttribute: () => 'ys_key' }, title: 'Home', referrer: '', visibilityState: 'visible' },
        location: { href: 'https://example.com/', pathname: '/' },
        localStorage: store(options.local), sessionStorage: store(),
        history: { pushState() {}, replaceState() {} },
        addEventListener(name: string, callback: (event?: any) => void) { listeners.set(name, [...(listeners.get(name) || []), callback]); },
        setInterval() {}, setTimeout() { return 0; }, clearTimeout() {},
        innerWidth: 1280, innerHeight: 800, scrollY: 0,
      });
      const fire = (name: string, event?: unknown) => (listeners.get(name) || []).forEach((callback) => callback(event));
      return { fetches, beacons, fire, window };
    };
    const settle = async () => { for (let index = 0; index < 8; index += 1) await Promise.resolve(); };

    it('sends the leaving-page messages once, as text/plain beacons the API can accept', async () => {
      const page = boot();
      await settle();
      page.fire('pagehide');
      page.fire('beforeunload');
      const ends = page.beacons.filter((beacon) => beacon.url.endsWith('/session/end'));
      expect(ends).toHaveLength(1);
      expect(page.beacons.every((beacon) => beacon.type.startsWith('text/plain'))).toBe(true);
      expect(page.beacons.some((beacon) => beacon.url.endsWith('/recordings/end'))).toBe(false);

      page.fire('pageshow', { persisted: true });
      page.fire('pagehide');
      expect(page.beacons.filter((beacon) => beacon.url.endsWith('/session/end'))).toHaveLength(2);
    });

    it('stamps each event with the page and viewport it happened on', async () => {
      const page = boot();
      await settle();
      page.fire('click', { clientX: 10, clientY: 20, target: { tagName: 'BUTTON', getAttribute: () => '' } });
      page.fire('pagehide');
      const collected = page.beacons.filter((beacon) => beacon.url.endsWith('/collect')).flatMap((beacon) => beacon.body.events as any[]);
      expect(collected.find((event) => event.type === 'click')).toMatchObject({ path: '/', url: 'https://example.com/', viewportWidth: 1280, viewportHeight: 800, x: 10, y: 20 });
    });

    it('treats a visitor with no consent answer as pending, not granted', async () => {
      const page = boot({ sessionStart: { success: false, message: 'Consent is required before tracking' } });
      await settle();
      const start = page.fetches.find((call) => call.url.endsWith('/session/start'));
      expect(start?.body.consent).toBe('pending');
      page.fire('pagehide');
      expect(page.beacons.some((beacon) => beacon.url.endsWith('/session/end'))).toBe(false);
    });

    it('starts one session when a consent call was queued before the script loaded', async () => {
      const page = boot({ queued: [['consent', 'granted']] });
      await settle();
      expect(page.fetches.filter((call) => call.url.endsWith('/session/start'))).toHaveLength(1);
      expect(page.fetches.find((call) => call.url.endsWith('/session/start'))?.body.consent).toBe('granted');
    });
  });

  it('heatmap snapshot creation is tenant-scoped and only uses current tenant events', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', domain: 'example.com' });
    db.websiteHeatmapSnapshot.create.mockResolvedValue({ id: 'snapshot-1' });
    db.websiteEvent.findMany.mockResolvedValue([]);
    db.websiteHeatmapSnapshot.update.mockResolvedValue({ id: 'snapshot-1', tenantId: 'tenant-1', siteId: 'site-1', status: 'READY' });

    await websiteAnalyticsService.createHeatmapSnapshot('tenant-1', {
      siteId: 'site-1',
      path: '/pricing',
      dateFrom: '2026-05-01T00:00:00.000Z',
      dateTo: '2026-05-13T00:00:00.000Z',
    });

    expect(db.websiteAnalyticsSite.findFirst).toHaveBeenCalledWith({ where: { id: 'site-1', tenantId: 'tenant-1' } });
    expect(db.websiteEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', path: '/pricing' }),
    }));
  });

  it('one tenant cannot read another tenant heatmap snapshot', async () => {
    db.websiteHeatmapSnapshot.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.getHeatmapSnapshot('snapshot-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteHeatmapSnapshot.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'snapshot-1', tenantId: 'tenant-2' } }));
  });

  it('heatmap points endpoint is tenant-scoped', async () => {
    db.websiteHeatmapSnapshot.findFirst.mockResolvedValue({ id: 'snapshot-1', tenantId: 'tenant-1' });
    db.websiteHeatmapPoint.findMany.mockResolvedValue([]);
    await websiteAnalyticsService.getHeatmapPoints('snapshot-1', 'tenant-1', { type: 'click' });
    expect(db.websiteHeatmapPoint.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { snapshotId: 'snapshot-1', tenantId: 'tenant-1', type: 'CLICK' },
    }));
  });

  it('click aggregation normalizes coordinates', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', domain: 'example.com' });
    db.websiteHeatmapSnapshot.create.mockResolvedValue({ id: 'snapshot-1' });
    db.websiteEvent.findMany.mockResolvedValue([
      { id: 'event-1', tenantId: 'tenant-1', siteId: 'site-1', type: 'click', path: '/pricing', x: 50, y: 100, viewportWidth: 100, viewportHeight: 200, payload: { element: { id: 'buy' } }, createdAt: new Date() },
    ]);
    db.websiteHeatmapSnapshot.update.mockResolvedValue({ id: 'snapshot-1', clickCount: 1 });

    await websiteAnalyticsService.createHeatmapSnapshot('tenant-1', {
      siteId: 'site-1',
      path: '/pricing',
      dateFrom: '2026-05-01T00:00:00.000Z',
      dateTo: '2026-05-13T00:00:00.000Z',
    });

    expect(db.websiteHeatmapPoint.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ type: 'CLICK', normalizedX: 0.5, normalizedY: 0.5, selector: '#buy' })],
    });
  });

  it('scroll aggregation calculates max and average scroll depth', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', domain: 'example.com' });
    db.websiteHeatmapSnapshot.create.mockResolvedValue({ id: 'snapshot-1' });
    db.websiteEvent.findMany.mockResolvedValue([
      { id: 'event-1', type: 'scroll', scrollY: 100, viewportHeight: 100, payload: { documentHeight: 400 }, createdAt: new Date() },
      { id: 'event-2', type: 'scroll', scrollY: 300, viewportHeight: 100, payload: { documentHeight: 400 }, createdAt: new Date() },
    ]);
    db.websiteHeatmapSnapshot.update.mockResolvedValue({ id: 'snapshot-1' });

    await websiteAnalyticsService.createHeatmapSnapshot('tenant-1', {
      siteId: 'site-1',
      path: '/pricing',
      dateFrom: '2026-05-01T00:00:00.000Z',
      dateTo: '2026-05-13T00:00:00.000Z',
    });

    expect(db.websiteHeatmapSnapshot.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ maxScrollDepth: 100, avgScrollDepth: 75 }),
    }));
  });

  it('device filter is applied during heatmap aggregation', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', domain: 'example.com' });
    db.websiteHeatmapSnapshot.create.mockResolvedValue({ id: 'snapshot-1' });
    db.websiteEvent.findMany.mockResolvedValue([]);
    db.websiteHeatmapSnapshot.update.mockResolvedValue({ id: 'snapshot-1' });

    await websiteAnalyticsService.createHeatmapSnapshot('tenant-1', {
      siteId: 'site-1',
      path: '/pricing',
      deviceType: 'mobile',
      dateFrom: '2026-05-01T00:00:00.000Z',
      dateTo: '2026-05-13T00:00:00.000Z',
    });

    expect(db.websiteEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ session: { device: { equals: 'mobile', mode: 'insensitive' } } }),
    }));
  });

  it('invalid heatmap siteId and date inputs are rejected', async () => {
    await expect(websiteAnalyticsService.createHeatmapSnapshot('tenant-1', {
      path: '/pricing',
      dateFrom: '2026-05-01T00:00:00.000Z',
      dateTo: '2026-05-13T00:00:00.000Z',
    })).rejects.toMatchObject({ statusCode: 400 });

    await expect(websiteAnalyticsService.createHeatmapSnapshot('tenant-1', {
      siteId: 'site-1',
      path: '/pricing',
      dateFrom: 'bad',
      dateTo: '2026-05-13T00:00:00.000Z',
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  const sessionWithEvents = (events: any[]) => ({
    id: 'session-1',
    tenantId: 'tenant-1',
    siteId: 'site-1',
    visitorId: 'visitor-1',
    entryUrl: 'https://example.com',
    events,
    recordings: [{ id: 'recording-1' }],
  });

  it('detects rage clicks', async () => {
    const base = new Date('2026-05-13T10:00:00.000Z').getTime();
    db.websiteSession.findFirst.mockResolvedValue(sessionWithEvents([
      { id: 'click-1', type: 'click', url: 'https://example.com/pricing', path: '/pricing', x: 120, y: 80, createdAt: new Date(base), payload: { element: { id: 'buy' } } },
      { id: 'click-2', type: 'click', url: 'https://example.com/pricing', path: '/pricing', x: 122, y: 83, createdAt: new Date(base + 300), payload: { element: { id: 'buy' } } },
      { id: 'click-3', type: 'click', url: 'https://example.com/pricing', path: '/pricing', x: 125, y: 84, createdAt: new Date(base + 900), payload: { element: { id: 'buy' } } },
    ]));

    await websiteAnalyticsService.analyzeSession('session-1', 'tenant-1');

    expect(db.websiteBehaviorSignal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', type: 'RAGE_CLICK', severity: 'LOW', selector: '#buy', recordingId: 'recording-1' }),
    }));
  });

  it('detects dead clicks', async () => {
    db.websiteSession.findFirst.mockResolvedValue(sessionWithEvents([
      { id: 'click-1', type: 'click', url: 'https://example.com/pricing', path: '/pricing', x: 50, y: 40, createdAt: new Date(), payload: { element: { tagName: 'button', id: 'start-demo' } } },
    ]));

    await websiteAnalyticsService.analyzeSession('session-1', 'tenant-1');

    expect(db.websiteBehaviorSignal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'DEAD_CLICK', severity: 'MEDIUM', selector: '#start-demo' }),
    }));
  });

  it('detects quick backs', async () => {
    const base = new Date('2026-05-13T10:00:00.000Z').getTime();
    db.websiteSession.findFirst.mockResolvedValue(sessionWithEvents([
      { id: 'pv-1', type: 'page_view', url: 'https://example.com/', path: '/', createdAt: new Date(base) },
      { id: 'pv-2', type: 'page_view', url: 'https://example.com/pricing', path: '/pricing', createdAt: new Date(base + 1000) },
      { id: 'pv-3', type: 'page_view', url: 'https://example.com/', path: '/', createdAt: new Date(base + 2200) },
    ]));

    await websiteAnalyticsService.analyzeSession('session-1', 'tenant-1');

    expect(db.websiteBehaviorSignal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'QUICK_BACK', severity: 'HIGH' }),
    }));
  });

  it('detects excessive scrolling', async () => {
    const base = new Date('2026-05-13T10:00:00.000Z').getTime();
    db.websiteSession.findFirst.mockResolvedValue(sessionWithEvents([100, 700, 120, 900, 150, 1000].map((scrollY, index) => ({
      id: `scroll-${index}`,
      type: 'scroll',
      url: 'https://example.com/features',
      path: '/features',
      scrollY,
      createdAt: new Date(base + index * 1000),
      payload: { documentHeight: 2000 },
    }))));

    await websiteAnalyticsService.analyzeSession('session-1', 'tenant-1');

    expect(db.websiteBehaviorSignal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'EXCESSIVE_SCROLL', severity: 'MEDIUM' }),
    }));
  });

  it('creates JS error signals and issue groups', async () => {
    db.websiteSession.findFirst.mockResolvedValue(sessionWithEvents([
      { id: 'err-1', type: 'js_error', url: 'https://example.com/pricing', path: '/pricing', createdAt: new Date(), payload: { message: 'Cannot read properties of undefined', stack: 'stack' } },
    ]));

    await websiteAnalyticsService.analyzeSession('session-1', 'tenant-1');

    expect(db.websiteBehaviorSignal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'JS_ERROR', severity: 'HIGH', message: 'Cannot read properties of undefined' }),
    }));
    expect(db.websiteIssueGroup.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', type: 'JS_ERROR' }),
    }));
  });

  it('detects broken interactions', async () => {
    const base = new Date('2026-05-13T10:00:00.000Z').getTime();
    db.websiteSession.findFirst.mockResolvedValue(sessionWithEvents([
      { id: 'click-1', type: 'click', url: 'https://example.com/signup', path: '/signup', x: 10, y: 20, createdAt: new Date(base), payload: { element: { tagName: 'button', id: 'submit' } } },
      { id: 'err-1', type: 'js_error', url: 'https://example.com/signup', path: '/signup', createdAt: new Date(base + 800), payload: { message: 'Submit failed' } },
    ]));

    await websiteAnalyticsService.analyzeSession('session-1', 'tenant-1');

    expect(db.websiteBehaviorSignal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'BROKEN_INTERACTION', severity: 'HIGH', selector: '#submit' }),
    }));
  });

  it('does not duplicate identical behavior signals when detection reruns', async () => {
    db.websiteBehaviorSignal.findFirst.mockResolvedValue({ id: 'existing-signal' });
    db.websiteSession.findFirst.mockResolvedValue(sessionWithEvents([
      { id: 'err-1', type: 'js_error', url: 'https://example.com/pricing', path: '/pricing', createdAt: new Date(), payload: { message: 'Boom' } },
    ]));

    await websiteAnalyticsService.analyzeSession('session-1', 'tenant-1');

    expect(db.websiteBehaviorSignal.create).not.toHaveBeenCalled();
    expect(db.websiteBehaviorSignal.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'existing-signal' } }));
  });

  it('one tenant cannot read another tenant behavior signal or issue', async () => {
    db.websiteBehaviorSignal.findFirst.mockResolvedValueOnce(null);
    await expect(websiteAnalyticsService.getBehaviorSignal('signal-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteBehaviorSignal.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'signal-1', tenantId: 'tenant-2' } }));

    db.websiteIssueGroup.findFirst.mockResolvedValueOnce(null);
    await expect(websiteAnalyticsService.getBehaviorIssue('issue-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteIssueGroup.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'issue-1', tenantId: 'tenant-2' } }));
  });

  it('issue status cannot be changed by another tenant', async () => {
    db.websiteIssueGroup.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.updateBehaviorIssueStatus('issue-1', 'tenant-2', { status: 'RESOLVED' })).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteIssueGroup.update).not.toHaveBeenCalled();
  });

  it('manual session analyze rejects cross-tenant sessions', async () => {
    db.websiteSession.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.analyzeSession('session-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteSession.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'session-1', tenantId: 'tenant-2' } }));
  });

  it('saved segment CRUD is tenant-scoped', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1' });
    const segment = await websiteAnalyticsService.createSegment('tenant-1', {
      siteId: 'site-1',
      name: 'High intent visitors',
      filters: { country: 'Canada', hasRageClick: true },
      tenantId: 'tenant-2',
    });

    expect(db.websiteAnalyticsSegment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', name: 'High intent visitors' }),
    }));
    expect(segment.tenantId).toBe('tenant-1');

    db.websiteAnalyticsSegment.findFirst.mockResolvedValueOnce({ id: 'segment-1', tenantId: 'tenant-1' });
    await websiteAnalyticsService.getSegment('segment-1', 'tenant-1');
    expect(db.websiteAnalyticsSegment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'segment-1', tenantId: 'tenant-1' } }));
  });

  it('one tenant cannot read update or delete another tenant segment', async () => {
    db.websiteAnalyticsSegment.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.getSegment('segment-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    await expect(websiteAnalyticsService.updateSegment('segment-1', 'tenant-2', { name: 'Nope' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(websiteAnalyticsService.deleteSegment('segment-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteAnalyticsSegment.update).not.toHaveBeenCalled();
    expect(db.websiteAnalyticsSegment.delete).not.toHaveBeenCalled();
  });

  it('filter builder applies country browser device date and url filters', async () => {
    db.websiteSession.findMany.mockResolvedValue([]);
    await websiteAnalyticsService.listSessions('tenant-1', {
      siteId: 'site-1',
      country: 'Canada',
      browser: 'Chrome',
      device: 'Desktop',
      dateFrom: '2026-05-01T00:00:00.000Z',
      dateTo: '2026-05-13T00:00:00.000Z',
      path: '/pricing',
    });

    expect(db.websiteSession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: 'tenant-1',
        siteId: 'site-1',
        country: { contains: 'Canada', mode: 'insensitive' },
        browser: { contains: 'Chrome', mode: 'insensitive' },
        device: { contains: 'Desktop', mode: 'insensitive' },
        startedAt: { gte: new Date('2026-05-01T00:00:00.000Z'), lte: new Date('2026-05-13T00:00:00.000Z') },
        AND: [{ OR: [{ entryUrl: { contains: '/pricing', mode: 'insensitive' } }, { exitUrl: { contains: '/pricing', mode: 'insensitive' } }] }],
      }),
    }));
  });

  it('behavior filters return matching sessions', async () => {
    db.websiteSession.findMany.mockResolvedValue([]);
    await websiteAnalyticsService.listSessions('tenant-1', { hasRageClick: 'true', hasDeadClick: 'true' });
    expect(db.websiteSession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        behaviorSignals: { some: { type: { in: ['RAGE_CLICK', 'DEAD_CLICK'] } } },
      }),
    }));
  });

  it('tag CRUD is tenant-scoped', async () => {
    db.websiteSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1' });
    await websiteAnalyticsService.createSessionTag('session-1', 'tenant-1', { name: 'pricing-interest' });
    expect(db.websiteSessionTag.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', name: 'pricing-interest' }),
    }));

    db.websiteSessionTag.findFirst.mockResolvedValueOnce(null);
    await expect(websiteAnalyticsService.deleteSessionTag('session-1', 'tag-other', 'tenant-1')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('identity update is tenant-scoped', async () => {
    db.websiteVisitor.findFirst.mockResolvedValue({ id: 'visitor-1', tenantId: 'tenant-1', siteId: 'site-1' });
    await websiteAnalyticsService.updateVisitorIdentity('visitor-1', 'tenant-1', { externalUserId: 'user-123', traits: { plan: 'pro' } });
    expect(db.websiteVisitor.findFirst).toHaveBeenCalledWith({ where: { id: 'visitor-1', tenantId: 'tenant-1' } });
    expect(db.websiteVisitorIdentity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', externalUserId: 'user-123' }),
    }));
  });

  it('public identify rejects invalid trackingKey', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue(null);
    await expect(websiteAnalyticsService.collect({
      trackingKey: 'bad',
      anonymousId: 'visitor-1',
      sessionKey: 'session-1',
      events: [{ type: 'identify', externalUserId: 'user-123' }],
    })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('public identify stores identity under correct tenant and site', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteVisitor.upsert.mockResolvedValue({ id: 'visitor-1' });
    db.websiteSession.create.mockResolvedValue({ id: 'session-1', hasJsError: false });
    db.websiteSession.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'session-1', siteId: 'site-1', visitorId: 'visitor-1', hasJsError: false });
    db.websiteEvent.createMany.mockResolvedValue({ count: 1 });
    db.websiteSession.update.mockResolvedValue({});
    db.websiteVisitor.update.mockResolvedValue({});

    await websiteAnalyticsService.collect({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-1',
      sessionKey: 'session-1',
      events: [{ type: 'identify', externalUserId: 'user-123', payload: { traits: { plan: 'pro' } } }],
    });

    expect(db.websiteVisitorIdentity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', externalUserId: 'user-123' }),
    }));
  });

  it('custom events are stored and filterable', async () => {
    db.websiteEvent.findMany.mockResolvedValue([]);
    await websiteAnalyticsService.listEvents('tenant-1', { customEventName: 'lead_created' });
    expect(db.websiteEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ type: 'custom_event', payload: { path: ['eventName'], equals: 'lead_created' } }),
    }));
  });

  it('payload sanitization rejects dangerous keys and oversized payloads', async () => {
    await expect(websiteAnalyticsService.createSegment('tenant-1', {
      name: 'Unsafe',
      filters: JSON.parse('{"__proto__":"bad"}'),
    })).rejects.toMatchObject({ statusCode: 400 });

    await expect(websiteAnalyticsService.createSegment('tenant-1', {
      name: 'Too large',
      filters: { blob: 'x'.repeat(25_000) },
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('funnel CRUD is tenant-scoped', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1' });
    const funnel = await websiteAnalyticsService.createFunnel('tenant-1', {
      siteId: 'site-1',
      name: 'Pricing conversion',
      steps: [{ name: 'Pricing', type: 'page', operator: 'contains', value: '/pricing' }],
    });
    expect(db.websiteFunnel.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', name: 'Pricing conversion' }),
    }));
    expect(funnel.tenantId).toBe('tenant-1');

    db.websiteFunnel.findFirst.mockResolvedValueOnce({ id: 'funnel-1', tenantId: 'tenant-1', siteId: 'site-1' });
    await websiteAnalyticsService.getFunnel('funnel-1', 'tenant-1');
    expect(db.websiteFunnel.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'funnel-1', tenantId: 'tenant-1' } }));
  });

  it('one tenant cannot access another tenant funnels or runs', async () => {
    db.websiteFunnel.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.getFunnel('funnel-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
    db.websiteFunnelRun.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.getFunnelRun('run-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('funnel run calculates ordered conversion and drop-off correctly', async () => {
    const base = new Date('2026-05-13T10:00:00.000Z').getTime();
    db.websiteFunnel.findFirst.mockResolvedValue({
      id: 'funnel-1',
      tenantId: 'tenant-1',
      siteId: 'site-1',
      steps: [
        { name: 'Pricing', type: 'page', operator: 'contains', value: '/pricing' },
        { name: 'Lead Created', type: 'custom_event', operator: 'equals', value: 'lead_created' },
      ],
    });
    db.websiteSession.findMany.mockResolvedValue([
      {
        id: 'session-converted',
        startedAt: new Date(base),
        entryUrl: '/pricing',
        exitUrl: '/thanks',
        events: [
          { id: 'pv-1', type: 'page_view', path: '/pricing', url: 'https://example.com/pricing', createdAt: new Date(base) },
          { id: 'ce-1', type: 'custom_event', path: '/pricing', url: 'https://example.com/pricing', payload: { eventName: 'lead_created' }, createdAt: new Date(base + 5000) },
        ],
        behaviorSignals: [],
        tags: [],
      },
      {
        id: 'session-drop',
        startedAt: new Date(base),
        entryUrl: '/pricing',
        exitUrl: '/pricing',
        events: [{ id: 'pv-2', type: 'page_view', path: '/pricing', url: 'https://example.com/pricing', createdAt: new Date(base) }],
        behaviorSignals: [],
        tags: [],
      },
    ]);

    await websiteAnalyticsService.runFunnel('funnel-1', 'tenant-1', { dateFrom: '2026-05-01T00:00:00.000Z', dateTo: '2026-05-13T23:59:59.000Z' });
    const readyUpdate = db.websiteFunnelRun.update.mock.calls.find((call: any[]) => call[0].data.status === 'READY')?.[0];
    expect(readyUpdate.data.totalEntrants).toBe(2);
    expect(readyUpdate.data.totalConversions).toBe(1);
    expect(readyUpdate.data.results.dropOffSessionsByStep['1']).toContain('session-drop');
  });

  it('page path and custom event funnel steps work', async () => {
    db.websiteFunnel.findFirst.mockResolvedValue({
      id: 'funnel-1',
      tenantId: 'tenant-1',
      siteId: 'site-1',
      steps: [
        { name: 'Feature', type: 'page', operator: 'contains', value: '/features' },
        { name: 'Signup', type: 'custom_event', operator: 'equals', value: 'signup' },
      ],
    });
    db.websiteSession.findMany.mockResolvedValue([{
      id: 'session-1',
      startedAt: new Date(),
      entryUrl: '/features',
      events: [
        { type: 'page_view', path: '/features', url: 'https://example.com/features', createdAt: new Date() },
        { type: 'custom_event', payload: { eventName: 'signup' }, url: 'https://example.com/features', createdAt: new Date(Date.now() + 1000) },
      ],
      behaviorSignals: [],
      tags: [],
    }]);

    await websiteAnalyticsService.runFunnel('funnel-1', 'tenant-1', {});
    const readyUpdate = db.websiteFunnelRun.update.mock.calls.find((call: any[]) => call[0].data.status === 'READY')?.[0];
    expect(readyUpdate.data.totalConversions).toBe(1);
  });

  it('segment filters are applied to funnel runs', async () => {
    db.websiteFunnel.findFirst.mockResolvedValue({ id: 'funnel-1', tenantId: 'tenant-1', siteId: 'site-1', steps: [{ name: 'Pricing', type: 'page', operator: 'contains', value: '/pricing' }] });
    db.websiteAnalyticsSegment.findFirst.mockResolvedValue({ id: 'segment-1', tenantId: 'tenant-1', filters: { country: 'Canada' } });
    db.websiteSession.findMany.mockResolvedValue([]);
    await websiteAnalyticsService.runFunnel('funnel-1', 'tenant-1', { segmentId: 'segment-1' });
    expect(db.websiteSession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ country: { contains: 'Canada', mode: 'insensitive' } }),
    }));
  });

  it('journey path extraction works and aggregates paths tenant-safely', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1' });
    db.websiteSession.findMany.mockResolvedValue([{
      id: 'session-1',
      tenantId: 'tenant-1',
      siteId: 'site-1',
      visitorId: 'visitor-1',
      startedAt: new Date(),
      durationMs: 2000,
      events: [
        { type: 'page_view', path: '/', url: 'https://example.com/', createdAt: new Date() },
        { type: 'page_view', path: '/pricing', url: 'https://example.com/pricing', createdAt: new Date() },
        { type: 'custom_event', payload: { eventName: 'lead_created' }, url: 'https://example.com/pricing', createdAt: new Date() },
      ],
      behaviorSignals: [],
    }]);

    await websiteAnalyticsService.analyzeJourneys('tenant-1', { siteId: 'site-1' });
    expect(db.websiteJourneyPath.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', converted: true, conversionEvent: 'lead_created' }),
    }));
    expect(db.websitePathAggregate.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', occurrenceCount: 1, conversionCount: 1 }),
    }));
  });

  it('path aggregates and run sessions endpoints are tenant-scoped', async () => {
    db.websitePathAggregate.findMany.mockResolvedValue([]);
    await websiteAnalyticsService.listJourneyAggregates('tenant-1', { siteId: 'site-1' });
    expect(db.websitePathAggregate.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', siteId: 'site-1' } }));

    db.websiteFunnelRun.findFirst.mockResolvedValue({ id: 'run-1', tenantId: 'tenant-1', siteId: 'site-1', results: { convertedSessions: ['session-1'], dropOffSessionsByStep: {} } });
    db.websiteSession.findMany.mockResolvedValue([]);
    await websiteAnalyticsService.listFunnelRunSessions('run-1', 'tenant-1', { converted: 'true' });
    expect(db.websiteSession.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', id: { in: ['session-1'] } }) }));
  });

  it('invalid funnel step definitions are rejected', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1' });
    await expect(websiteAnalyticsService.createFunnel('tenant-1', {
      siteId: 'site-1',
      name: 'Bad funnel',
      steps: [{ name: 'Bad', type: 'unknown', operator: 'contains', value: 'x' }],
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('generates tenant-scoped AI insights with redacted context', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1' });
    db.websiteSession.findMany.mockResolvedValue([
      { id: 'session-1', entryUrl: '/pricing', exitUrl: '/signup', browser: 'Chrome', device: 'desktop', country: 'CA', durationMs: 120000, pageCount: 3, eventCount: 8, hasJsError: false },
    ]);
    db.websiteIssueGroup.findMany.mockResolvedValue([{ id: 'issue-1', tenantId: 'tenant-1', siteId: 'site-1', type: 'RAGE_CLICK', severity: 'HIGH', occurrenceCount: 4 }]);

    const result = await websiteAnalyticsService.generateAiInsight('tenant-1', {
      type: 'TREND_SUMMARY',
      siteId: 'site-1',
      filters: { email: 'person@example.com', phone: '4165551212' },
    }, 'user-1');

    expect(result).toMatchObject({ tenantId: 'tenant-1', siteId: 'site-1', type: 'TREND_SUMMARY' });
    expect(db.websiteSession.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1' }) }));
    expect(db.websiteAiInsight.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ createdById: 'user-1' }) }));
    const contextSummary = (llmAdapterService.generate as jest.Mock).mock.calls[0][0].contextSummary;
    expect(contextSummary).not.toContain('person@example.com');
    expect(contextSummary).not.toContain('4165551212');
  });

  it('rejects AI insight generation for another tenant source', async () => {
    db.websiteSession.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.generateAiInsight('tenant-1', {
      type: 'SESSION_SUMMARY',
      sourceType: 'SESSION',
      sourceId: 'session-other',
    })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects cross-tenant AI session and recording summaries', async () => {
    db.websiteSession.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.summarizeAiSession('session-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });

    db.websiteRecording.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.summarizeAiRecording('recording-1', 'tenant-2')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('lists and updates AI insights within tenant scope', async () => {
    db.websiteAiInsight.findMany.mockResolvedValue([{ id: 'ai-1', tenantId: 'tenant-1', status: 'GENERATED', type: 'BEHAVIOR_INSIGHT' }]);
    await websiteAnalyticsService.listAiInsights('tenant-1', { siteId: 'site-1', type: 'BEHAVIOR_INSIGHT', severity: 'HIGH', status: 'GENERATED' });
    expect(db.websiteAiInsight.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', siteId: 'site-1', type: 'BEHAVIOR_INSIGHT', severity: 'HIGH', status: 'GENERATED' },
    }));

    db.websiteAiInsight.findFirst.mockResolvedValue({ id: 'ai-1', tenantId: 'tenant-1' });
    await websiteAnalyticsService.updateAiInsightStatus('ai-1', 'tenant-1', { status: 'ARCHIVED' });
    expect(db.websiteAiInsight.update).toHaveBeenCalledWith({ where: { id: 'ai-1' }, data: { status: 'ARCHIVED' } });
  });

  it('keeps AI chat context tenant-scoped', async () => {
    db.websiteAiConversation.findFirst.mockResolvedValue({ id: 'conversation-1', tenantId: 'tenant-1', siteId: 'site-1', filters: {} });
    db.websiteSession.findMany.mockResolvedValue([{ id: 'session-1', entryUrl: '/pricing', pageCount: 1, eventCount: 2, hasJsError: false }]);

    await websiteAnalyticsService.createAiMessage('conversation-1', 'tenant-1', { content: 'Which recordings should I watch first?' });

    expect(db.websiteSession.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1' }) }));
    expect(db.websiteAiMessage.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tenantId: 'tenant-1', role: 'USER' }) }));
    expect(db.websiteAiMessage.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tenantId: 'tenant-1', role: 'ASSISTANT' }) }));
  });

  it('bounds AI prompt payload size', async () => {
    db.websiteSession.findMany.mockResolvedValue(Array.from({ length: 20 }, (_, index) => ({
      id: `session-${index}`,
      entryUrl: `/pricing-${index}-${'x'.repeat(2000)}`,
      pageCount: 3,
      eventCount: 10,
      hasJsError: false,
    })));

    await websiteAnalyticsService.generateAiInsight('tenant-1', { type: 'TREND_SUMMARY' });
    const contextSummary = (llmAdapterService.generate as jest.Mock).mock.calls[0][0].contextSummary;
    expect(Buffer.byteLength(contextSummary, 'utf8')).toBeLessThanOrEqual(18000);
  });

  it('heartbeat creates or updates live session state', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', sessionKey: 'session-123', startedAt: new Date(), pageCount: 2, eventCount: 5 });
    db.websiteLiveSessionState.upsert.mockResolvedValue({ id: 'live-1', tenantId: 'tenant-1', siteId: 'site-1', sessionId: 'session-1', currentPath: '/pricing', lastEventAt: new Date(), pageCount: 2, eventCount: 5, isRecording: false, hasJsError: false, hasBehaviorSignal: false });

    const result = await websiteAnalyticsService.liveHeartbeat({
      trackingKey: 'ys_key',
      sessionKey: 'session-123',
      url: 'https://example.com/pricing',
      path: '/pricing',
      title: 'Pricing',
    });

    expect(result).toMatchObject({ active: true, sessionId: 'session-1' });
    expect(db.websiteLiveSessionState.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { sessionId: 'session-1' },
      create: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', currentPath: '/pricing' }),
    }));
  });

  it('invalid trackingKey heartbeat is rejected', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue(null);
    await expect(websiteAnalyticsService.liveHeartbeat({ trackingKey: 'bad', sessionKey: 'session-123' })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('heartbeat cannot update another site session', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteSession.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.liveHeartbeat({ trackingKey: 'ys_key', sessionKey: 'session-123' })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('live overview and sessions are tenant-scoped and exclude expired sessions', async () => {
    const fresh = new Date();
    db.websiteLiveSessionState.findMany.mockResolvedValue([
      { id: 'live-1', tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', currentPath: '/pricing', lastEventAt: fresh, isRecording: true, hasJsError: true, hasBehaviorSignal: true },
    ]);

    const overview = await websiteAnalyticsService.getLiveOverview('tenant-1', { siteId: 'site-1' });
    expect(overview).toMatchObject({ activeSessionCount: 1, activeVisitors: 1, liveErrorsCount: 1, liveBehaviorAlertsCount: 1, activeRecordingsCount: 1 });
    expect(db.websiteLiveSessionState.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', lastEventAt: expect.objectContaining({ gte: expect.any(Date) }) }),
    }));

    await websiteAnalyticsService.listLiveSessions('tenant-1', { siteId: 'site-1', device: 'Desktop', hasJsError: 'true' });
    expect(db.websiteLiveSessionState.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', device: { contains: 'Desktop', mode: 'insensitive' }, hasJsError: true }),
    }));
  });

  it('live JS error updates hasJsError', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true });
    db.websiteVisitor.upsert.mockResolvedValue({ id: 'visitor-1', tenantId: 'tenant-1', siteId: 'site-1' });
    db.websiteSession.findUnique.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', sessionKey: 'session-123', startedAt: new Date(), pageCount: 0, eventCount: 0, hasJsError: false });
    db.websiteSession.update.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1', visitorId: 'visitor-1', sessionKey: 'session-123', startedAt: new Date(), pageCount: 0, eventCount: 0, hasJsError: true });
    db.websiteEvent.createMany.mockResolvedValue({ count: 1 });

    await websiteAnalyticsService.collect({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-123',
      sessionKey: 'session-123',
      events: [{ type: 'js_error', url: 'https://example.com/pricing', path: '/pricing', payload: { message: 'Boom' } }],
    });

    expect(db.websiteLiveSessionState.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ hasJsError: true, lastEventType: 'js_error' }),
    }));
  });

  it('behavior signal updates live behavior alert state', async () => {
    db.websiteSession.findFirst.mockResolvedValue({
      id: 'session-1',
      tenantId: 'tenant-1',
      siteId: 'site-1',
      visitorId: 'visitor-1',
      entryUrl: 'https://example.com',
      startedAt: new Date(),
      events: [
        { id: 'e1', type: 'click', path: '/', url: 'https://example.com', x: 10, y: 10, payload: { element: { tagName: 'button', id: 'cta' } }, createdAt: new Date() },
      ],
      recordings: [],
    });

    await websiteAnalyticsService.analyzeSession('session-1', 'tenant-1');
    expect(db.websiteLiveSessionState.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { sessionId: 'session-1' },
      data: expect.objectContaining({ hasBehaviorSignal: true, lastEventType: 'behavior_signal' }),
    }));
  });

  it('SSE broadcaster only emits current tenant events', async () => {
    const writes: string[] = [];
    const response = {
      write: jest.fn((chunk: string) => writes.push(chunk)),
      on: jest.fn(),
    } as any;
    const id = websiteAnalyticsLiveBroadcaster.subscribe({
      tenantId: 'tenant-1',
      siteId: 'site-1',
      eventTypes: new Set(),
      response,
    });
    writes.length = 0;

    websiteAnalyticsLiveBroadcaster.publish({ type: 'session.started', tenantId: 'tenant-2', siteId: 'site-1', payload: { sessionId: 'other' } });
    expect(writes.join('')).not.toContain('other');

    websiteAnalyticsLiveBroadcaster.publish({ type: 'session.started', tenantId: 'tenant-1', siteId: 'site-1', payload: { sessionId: 'session-1' } });
    expect(writes.join('')).toContain('session.started');
    expect(writes.join('')).toContain('session-1');
    websiteAnalyticsLiveBroadcaster.unsubscribe(id);
  });

  it('integration CRUD is tenant-scoped and ignores spoofed tenantId', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1' });

    const integration = await websiteAnalyticsService.createIntegration('tenant-1', {
      tenantId: 'tenant-2',
      siteId: 'site-1',
      provider: 'GOOGLE_ANALYTICS',
      name: 'GA4',
      config: { measurementId: 'G-123' },
    }, 'user-1');

    expect(db.websiteAnalyticsIntegration.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', provider: 'GOOGLE_ANALYTICS', createdById: 'user-1' }),
    }));
    expect(integration.tenantId).toBe('tenant-1');

    db.websiteAnalyticsIntegration.findFirst.mockResolvedValueOnce({ id: 'integration-1', tenantId: 'tenant-1', provider: 'GOOGLE_ANALYTICS' });
    await websiteAnalyticsService.updateIntegration('integration-1', 'tenant-1', { name: 'GA4 Production' });
    expect(db.websiteAnalyticsIntegration.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'integration-1', tenantId: 'tenant-1' } }));
    expect(db.websiteAnalyticsIntegration.update).toHaveBeenCalledWith({ where: { id: 'integration-1' }, data: { name: 'GA4 Production' } });
  });

  it('custom webhook setup blocks private and local URLs', async () => {
    await expect(websiteAnalyticsService.createIntegration('tenant-1', {
      provider: 'CUSTOM_WEBHOOK',
      name: 'Unsafe webhook',
      config: { webhookUrl: 'http://localhost:3000/hook' },
    })).rejects.toMatchObject({ statusCode: 400 });

    await expect(websiteAnalyticsService.createIntegration('tenant-1', {
      provider: 'CUSTOM_WEBHOOK',
      name: 'Private webhook',
      config: { webhookUrl: 'http://192.168.1.10/hook' },
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('webhook delivery reads are tenant-scoped', async () => {
    db.websiteAnalyticsIntegration.findFirst.mockResolvedValue({ id: 'integration-1', tenantId: 'tenant-1', provider: 'CUSTOM_WEBHOOK' });
    db.websiteAnalyticsWebhookDelivery.findMany.mockResolvedValue([]);

    await websiteAnalyticsService.listIntegrationDeliveries('integration-1', 'tenant-1');

    expect(db.websiteAnalyticsWebhookDelivery.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', integrationId: 'integration-1' },
    }));
  });

  it('privacy settings update stays tenant-scoped', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', privacySettings: {} });
    db.websiteAnalyticsSite.update.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', privacySettings: { trackingEnabled: false } });

    await websiteAnalyticsService.updateSite('site-1', 'tenant-1', { privacySettings: { trackingEnabled: false, consentMode: true } });

    expect(db.websiteAnalyticsSite.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'site-1', tenantId: 'tenant-1' } }));
    expect(db.websiteAnalyticsSite.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'site-1' },
      data: expect.objectContaining({ privacySettings: expect.objectContaining({ trackingEnabled: false, consentMode: true }) }),
    }));
  });

  it('consent mode prevents public tracking before consent is granted', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true, privacySettings: { consentMode: true } });

    await expect(websiteAnalyticsService.startSession({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-1',
      sessionKey: 'session-1',
      url: 'https://example.com',
    })).rejects.toMatchObject({ statusCode: 403 });

    expect(db.websiteVisitor.upsert).not.toHaveBeenCalled();
  });

  it('tracking disabled blocks public event collection', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true, privacySettings: { trackingEnabled: false } });

    await expect(websiteAnalyticsService.collect({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-1',
      sessionKey: 'session-1',
      events: [{ type: 'page_view', url: 'https://example.com' }],
    })).rejects.toMatchObject({ statusCode: 403 });

    expect(db.websiteEvent.createMany).not.toHaveBeenCalled();
  });

  it('allowed domains reject public tracking from another domain', async () => {
    db.websiteAnalyticsSite.findUnique.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', trackingKey: 'ys_key', isActive: true, privacySettings: { allowedDomains: ['good.example.com'] } });

    await expect(websiteAnalyticsService.collect({
      trackingKey: 'ys_key',
      anonymousId: 'visitor-1',
      sessionKey: 'session-1',
      url: 'https://bad.example.com/pricing',
      events: [{ type: 'page_view', url: 'https://bad.example.com/pricing' }],
    })).rejects.toMatchObject({ statusCode: 403 });

    expect(db.websiteEvent.createMany).not.toHaveBeenCalled();
  });

  it('visitor export only includes current tenant data', async () => {
    db.websiteVisitor.findFirst.mockResolvedValue({ id: 'visitor-1', tenantId: 'tenant-1', siteId: 'site-1' });
    db.websiteSession.findMany.mockResolvedValue([{ id: 'session-1', tenantId: 'tenant-1' }]);
    db.websiteEvent.findMany.mockResolvedValue([{ id: 'event-1', tenantId: 'tenant-1' }]);
    db.websiteRecording.findMany.mockResolvedValue([]);
    db.websiteSessionTag.findMany.mockResolvedValue([]);
    db.websiteVisitorIdentity.findFirst.mockResolvedValue(null);

    await websiteAnalyticsService.exportVisitor('tenant-1', { visitorId: 'visitor-1' });

    expect(db.websiteVisitor.findFirst).toHaveBeenCalledWith({ where: { id: 'visitor-1', tenantId: 'tenant-1' } });
    expect(db.websiteSession.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', visitorId: 'visitor-1' } }));
    expect(db.websiteEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', visitorId: 'visitor-1' } }));
  });

  it('visitor delete only removes current tenant data', async () => {
    db.websiteVisitor.findFirst.mockResolvedValue({ id: 'visitor-1', tenantId: 'tenant-1', siteId: 'site-1' });
    db.websiteRecording.findMany.mockResolvedValue([]);

    await websiteAnalyticsService.deleteVisitor('tenant-1', { visitorId: 'visitor-1' });

    expect(db.websiteEvent.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', visitorId: 'visitor-1' } });
    expect(db.websiteSession.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', visitorId: 'visitor-1' } });
    expect(db.websiteVisitorIdentity.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', visitorId: 'visitor-1' } });
  });

  it('session delete removes tenant-scoped session data and chunk files safely', async () => {
    db.websiteSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', siteId: 'site-1' });
    db.websiteRecording.findMany.mockResolvedValue([{ id: 'recording-1', chunks: [{ storagePath: 'tenant-1/site-1/session-1/chunk-000001.json.gz' }] }]);

    await websiteAnalyticsService.deleteSessionPrivacy('session-1', 'tenant-1');

    expect(db.websiteEvent.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', sessionId: 'session-1' } });
    expect(db.websiteBehaviorSignal.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', sessionId: 'session-1' } });
    expect(db.websiteSession.delete).toHaveBeenCalledWith({ where: { id: 'session-1' } });
  });

  it('retention cleanup deletes old tenant data only', async () => {
    db.websiteAnalyticsSite.findFirst.mockResolvedValue({ id: 'site-1', tenantId: 'tenant-1', privacySettings: { dataRetentionDays: 30, recordingRetentionDays: 14 } });
    db.websiteSession.count.mockResolvedValue(1);
    db.websiteEvent.count.mockResolvedValue(2);
    db.websiteRecording.count.mockResolvedValue(1);
    db.websiteHeatmapSnapshot.count.mockResolvedValue(1);
    db.websiteRecording.findMany.mockResolvedValue([]);

    await websiteAnalyticsService.runRetentionCleanup('tenant-1', { siteId: 'site-1' });

    expect(db.websiteEvent.deleteMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1' }) }));
    expect(db.websiteSession.deleteMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1' }) }));
    expect(db.websiteRecording.deleteMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1' }) }));
  });

  it('report endpoints are tenant-scoped and filter-aware', async () => {
    db.websiteSession.count.mockResolvedValue(3);
    db.websiteVisitor.count.mockResolvedValue(2);
    db.websiteEvent.count.mockResolvedValue(5);
    db.websiteSession.aggregate.mockResolvedValue({ _avg: { durationMs: 1200 } });
    db.websiteFunnelRun.findMany.mockResolvedValue([{ totalConversions: 1 }]);

    await websiteAnalyticsService.reportOverview('tenant-1', { siteId: 'site-1', device: 'desktop' });

    expect(db.websiteSession.count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1', device: { contains: 'desktop', mode: 'insensitive' } }),
    }));
    expect(db.websiteEvent.count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', siteId: 'site-1' }),
    }));
  });

  it('storage usage does not expose another tenant', async () => {
    await websiteAnalyticsService.storageUsage('tenant-1', { siteId: 'site-1' });

    expect(db.websiteRecording.aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', siteId: 'site-1' } }));
    expect(db.websiteEvent.count).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', siteId: 'site-1' } }));
  });

  it('admin reprocess rejects cross-tenant sessions', async () => {
    db.websiteSession.findFirst.mockResolvedValue(null);
    await expect(websiteAnalyticsService.reprocessSession('session-other', 'tenant-1')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.websiteSession.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'session-other', tenantId: 'tenant-1' } }));
  });
});

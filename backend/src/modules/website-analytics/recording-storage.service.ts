import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import zlib from 'zlib';
import { promisify } from 'util';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const MAX_RECORDING_CHUNK_BYTES = Number(process.env.RECORDING_MAX_CHUNK_BYTES || 750_000);
const MAX_SNAPSHOT_RECORDING_CHUNK_BYTES = Number(process.env.RECORDING_MAX_SNAPSHOT_CHUNK_BYTES || 5_000_000);

function safeSegment(value: string, field: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(value)) {
    throw new BadRequestError(`Invalid ${field}`, ErrorCodes.VALIDATION_FAILED);
  }
  return value;
}

function rootPath() {
  return path.resolve(process.env.RECORDING_STORAGE_PATH || path.join(process.cwd(), 'storage', 'recordings'));
}

let cachedStorage: { fingerprint: string; bucket: string; client: S3Client } | null = null;

function objectStorage() {
  const endpoint = process.env.RECORDING_S3_ENDPOINT;
  const bucket = process.env.RECORDING_S3_BUCKET;
  const accessKeyId = process.env.RECORDING_S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.RECORDING_S3_SECRET_ACCESS_KEY;
  if (!endpoint && !bucket && !accessKeyId && !secretAccessKey) return null;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('Recording object storage configuration is incomplete');
  }
  const fingerprint = [endpoint, bucket, accessKeyId, secretAccessKey, process.env.RECORDING_S3_REGION].join('\0');
  if (cachedStorage?.fingerprint === fingerprint) return cachedStorage;
  cachedStorage?.client.destroy();
  cachedStorage = {
    fingerprint,
    bucket,
    client: new S3Client({
      endpoint,
      region: process.env.RECORDING_S3_REGION || 'us-east-1',
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    }),
  };
  return cachedStorage;
}

function objectKey(storagePath: string) {
  return `recordings/${storagePath.split(path.sep).join('/')}`;
}

function chunkRelativePath(tenantId: string, siteId: string, sessionId: string, sequence: number) {
  const file = `chunk-${String(sequence).padStart(6, '0')}.json.gz`;
  return path.join(
    safeSegment(tenantId, 'tenantId'),
    safeSegment(siteId, 'siteId'),
    safeSegment(sessionId, 'sessionId'),
    file
  );
}

export class RecordingStorageService {
  get maxChunkBytes() {
    return MAX_RECORDING_CHUNK_BYTES;
  }

  get maxSnapshotChunkBytes() {
    return MAX_SNAPSHOT_RECORDING_CHUNK_BYTES;
  }

  async writeChunk(params: {
    tenantId: string;
    siteId: string;
    sessionId: string;
    sequence: number;
    events: unknown[];
    maxBytes?: number;
  }) {
    const payload = JSON.stringify({ events: params.events });
    const rawBytes = Buffer.byteLength(payload, 'utf8');
    if (rawBytes > (params.maxBytes || MAX_RECORDING_CHUNK_BYTES)) {
      throw new BadRequestError('Recording chunk payload is too large', ErrorCodes.VALIDATION_FAILED);
    }
    const compressed = await gzip(Buffer.from(payload));
    const relativePath = chunkRelativePath(params.tenantId, params.siteId, params.sessionId, params.sequence);
    const fullPath = this.resolvePath(relativePath);
    const remote = objectStorage();
    if (remote) {
      await remote.client.send(new PutObjectCommand({
        Bucket: remote.bucket, Key: objectKey(relativePath), Body: compressed,
        ContentType: 'application/json', ContentEncoding: 'gzip',
      }));
    } else {
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, compressed);
    }
    return {
      storagePath: relativePath,
      checksum: crypto.createHash('sha256').update(compressed).digest('hex'),
      sizeBytes: compressed.length,
      rawBytes,
    };
  }

  async readChunk(storagePath: string) {
    const fullPath = this.resolvePath(storagePath);
    try {
      let compressed: Buffer;
      try {
        compressed = await fs.readFile(fullPath);
      } catch (error: any) {
        if (error?.code !== 'ENOENT') throw error;
        const remote = objectStorage();
        if (!remote) throw error;
        const response = await remote.client.send(new GetObjectCommand({
          Bucket: remote.bucket, Key: objectKey(storagePath),
        }));
        if (!response.Body) throw new NotFoundError('Recording chunk file not found', ErrorCodes.RESOURCE_NOT_FOUND);
        compressed = Buffer.from(await response.Body.transformToByteArray());
      }
      const decompressed = await gunzip(compressed);
      const parsed = JSON.parse(decompressed.toString('utf8'));
      return Array.isArray(parsed.events) ? parsed.events : [];
    } catch (error: any) {
      if (error?.code === 'ENOENT' || error?.name === 'NoSuchKey') {
        throw new NotFoundError('Recording chunk file not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      throw error;
    }
  }

  async deleteChunk(storagePath: string) {
    const fullPath = this.resolvePath(storagePath);
    const remote = objectStorage();
    if (remote) {
      await remote.client.send(new DeleteObjectCommand({
        Bucket: remote.bucket, Key: objectKey(storagePath),
      }));
    }
    await fs.unlink(fullPath).catch((error: any) => {
      if (error?.code !== 'ENOENT') throw error;
    });
  }

  private resolvePath(storagePath: string) {
    const root = rootPath();
    const fullPath = path.resolve(root, storagePath);
    if (!fullPath.startsWith(root + path.sep)) {
      throw new BadRequestError('Invalid recording storage path', ErrorCodes.VALIDATION_FAILED);
    }
    return fullPath;
  }
}

export const recordingStorageService = new RecordingStorageService();

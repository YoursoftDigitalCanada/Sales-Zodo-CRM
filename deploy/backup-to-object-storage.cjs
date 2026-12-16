#!/usr/bin/env node
// Copies the Sales CRM database and uploaded files to the private object-storage bucket.
// Streams straight to storage, so it needs no free disk space.
// Runs on the server with the live backend/.env. Prints sizes and names only, never settings or data.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { createRequire } = require('module');
const { pipeline } = require('stream/promises');

const APP_DIR = process.env.SALES_CRM_APP_DIR || '/var/www/sales-zodo-crm';
const BACKEND = path.join(APP_DIR, 'backend');
const KEEP = 30;
const PART_BYTES = 16 * 1024 * 1024;
const NAME = /^\d{8}T\d{6}Z\.(dump|tar\.gz)$/;

function fail(message) { throw new Error(message); }

function run(command, args, env, okCodes = [0]) {
  const result = spawnSync(command, args, { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) fail(`${command} could not start: ${result.error.code}`);
  // Tool messages can quote connection details, so only the exit code is reported.
  if (!okCodes.includes(result.status)) fail(`${command} failed with exit code ${result.status}`);
  return result.stdout;
}

async function sha256(stream) {
  const hash = crypto.createHash('sha256');
  await pipeline(stream, hash);
  return hash.digest('hex');
}

const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

async function main() {
  const load = createRequire(path.join(fs.realpathSync(path.join(BACKEND, 'dist')), 'backup.js'));
  const env = load('dotenv').parse(fs.readFileSync(path.join(BACKEND, '.env')));
  const s3 = load('@aws-sdk/client-s3');

  const endpoint = env.RECORDING_S3_ENDPOINT;
  const bucket = env.RECORDING_S3_BUCKET;
  if (!endpoint || !bucket || !env.RECORDING_S3_ACCESS_KEY_ID || !env.RECORDING_S3_SECRET_ACCESS_KEY) fail('Object storage is not configured on this server');
  if (!endpoint.startsWith('https://') && process.env.BACKUP_ALLOW_HTTP !== 'test-only') fail('Object storage must use https');
  const client = new s3.S3Client({
    endpoint,
    region: env.RECORDING_S3_REGION || 'us-east-1',
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: env.RECORDING_S3_ACCESS_KEY_ID, secretAccessKey: env.RECORDING_S3_SECRET_ACCESS_KEY },
  });

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  // Uploads a command's output in parts. The object only appears once the command has finished cleanly.
  async function store(kind, name, command, args, extraEnv, okCodes, check) {
    const key = `backups/${kind}/${name}`;
    const target = { Bucket: bucket, Key: key };
    const { UploadId } = await client.send(new s3.CreateMultipartUploadCommand({ ...target, ContentType: 'application/octet-stream' }));
    const hash = crypto.createHash('sha256');
    const parts = [];
    let size = 0;
    const child = spawn(command, args, { env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'pipe', 'ignore'] });
    const finished = new Promise((resolve) => {
      child.once('error', (error) => resolve(error.code));
      child.once('close', resolve);
    });
    try {
      let pending = [];
      let held = 0;
      const send = async (body) => {
        const PartNumber = parts.length + 1;
        const sent = await client.send(new s3.UploadPartCommand({ ...target, UploadId, PartNumber, Body: body, ContentLength: body.length }));
        parts.push({ PartNumber, ETag: sent.ETag });
      };
      for await (const chunk of child.stdout) {
        hash.update(chunk);
        size += chunk.length;
        pending.push(chunk);
        held += chunk.length;
        if (held >= PART_BYTES) {
          const all = Buffer.concat(pending);
          await send(all.subarray(0, PART_BYTES));
          pending = [all.subarray(PART_BYTES)];
          held -= PART_BYTES;
        }
      }
      const code = await finished;
      if (!okCodes.includes(code)) fail(`${command} failed with exit code ${code}`);
      if (held || !parts.length) await send(Buffer.concat(pending));
      await client.send(new s3.CompleteMultipartUploadCommand({ ...target, UploadId, MultipartUpload: { Parts: parts } }));
    } catch (error) {
      child.kill();
      await client.send(new s3.AbortMultipartUploadCommand({ ...target, UploadId })).catch(() => {});
      throw error;
    }

    const remove = () => client.send(new s3.DeleteObjectCommand(target));
    const saved = await client.send(new s3.GetObjectCommand(target));
    if (await sha256(saved.Body) !== hash.digest('hex')) {
      await remove();
      fail(`${key} did not match the original after upload, so it was removed`);
    }
    if (!(await check(async () => (await client.send(new s3.GetObjectCommand(target))).Body))) {
      await remove();
      fail(`${key} could not be read back as a valid backup, so it was removed`);
    }
    const open = await fetch(`${endpoint.replace(/\/$/, '')}/${bucket}/${key}`, { method: 'HEAD' });
    if (open.ok) {
      await remove();
      fail('The bucket is readable without a key, so the new copy was removed');
    }
    console.log(`Stored and checked ${key} (${megabytes(size)})`);
    if (kind !== 'archive') await prune(kind); // archives are one-off copies and are never removed here
  }

  // Feeds a stored copy to a reading tool and returns what it printed, or null when it cannot read it.
  async function readBack(body, command, args) {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'] });
    const finished = new Promise((resolve) => {
      child.once('error', () => resolve(-1));
      child.once('close', resolve);
    });
    let lines = '';
    child.stdout.setEncoding('utf8').on('data', (text) => { lines += text; });
    // The reader may stop early once it has the contents list, which closes the pipe.
    await pipeline(body, child.stdin).catch(() => {});
    return (await finished) === 0 ? lines : null;
  }

  // Only reached after the new copy is verified. Touches only names this script creates.
  async function prune(kind) {
    const prefix = `backups/${kind}/`;
    const names = [];
    let token;
    do {
      const page = await client.send(new s3.ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
      for (const item of page.Contents || []) if (NAME.test(item.Key.slice(prefix.length))) names.push(item.Key);
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    const old = names.sort().reverse().slice(KEEP);
    for (const key of old) await client.send(new s3.DeleteObjectCommand({ Bucket: bucket, Key: key }));
    console.log(`${kind}: ${names.length - old.length} backups kept, ${old.length} older removed`);
  }

  try {
    if (process.env.ARCHIVE_FOLDERS) {
      // One-off copy of old folders before they are cleared. Any unreadable or changing file fails the copy.
      for (const folder of process.env.ARCHIVE_FOLDERS.split(':')) {
        if (!fs.statSync(folder).isDirectory()) fail(`${folder} is not a folder`);
        const args = ['-n', 'tar', '--exclude=node_modules', '-czf', '-', '-C', path.dirname(folder), path.basename(folder)];
        await store('archive', `${stamp}-${path.basename(folder)}.tar.gz`, 'sudo', args, {}, [0], async (body) => {
          const list = await readBack(await body(), 'tar', ['-tzf', '-']);
          if (list) console.log(`${path.basename(folder)} copy holds ${list.split('\n').filter((line) => line && !line.endsWith('/')).length} files`);
          return Boolean(list);
        });
      }
      console.log('Archive complete');
      return;
    }
    const url = new URL(env.DATABASE_URL || fail('DATABASE_URL is missing'));
    const pg = {
      PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
      ...(url.searchParams.get('sslmode') ? { PGSSLMODE: url.searchParams.get('sslmode') } : {}),
    };
    const disk = fs.statfsSync(BACKEND);
    const databaseBytes = Number(run('psql', ['-XAtc', 'select pg_database_size(current_database())'], pg));
    console.log(`Server disk free: ${megabytes(disk.bavail * disk.bsize)} of ${megabytes(disk.blocks * disk.bsize)}; database size: ${megabytes(databaseBytes)}`);
    await store('database', `${stamp}.dump`, 'pg_dump', ['--format=custom', '--no-owner', '--no-privileges'], pg, [0], async (body) => {
      const list = await readBack(await body(), 'pg_restore', ['--list']);
      const tables = (list || '').split('\n').filter((line) => / TABLE DATA /.test(line)).length;
      console.log(`Database copy holds ${tables} tables`);
      return tables > 0;
    });

    const uploads = path.resolve(BACKEND, env.UPLOAD_PATH || './uploads');
    if (fs.existsSync(uploads)) {
      // Exit code 1 means a file changed while it was being read, which is normal on a live site.
      await store('uploads', `${stamp}.tar.gz`, 'tar', ['-czf', '-', '-C', path.dirname(uploads), path.basename(uploads)], {}, [0, 1], async (body) => {
        const list = await readBack(await body(), 'tar', ['-tzf', '-']);
        if (list) console.log(`Uploads copy holds ${list.split('\n').filter((line) => line && !line.endsWith('/')).length} files`);
        return list !== null;
      });
    } else {
      console.log('No uploads folder on this server');
    }
    console.log('Backup complete');
  } finally {
    client.destroy();
  }
}

main().catch((error) => {
  console.error(`Backup failed: ${error.name === 'Error' ? error.message : error.name}`);
  process.exitCode = 1;
});

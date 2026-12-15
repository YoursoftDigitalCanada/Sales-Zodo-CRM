#!/usr/bin/env node
// Copies the Sales CRM database and uploaded files to the private object-storage bucket.
// Runs on the server with the live backend/.env. Prints sizes and names only, never settings or data.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { createRequire } = require('module');
const { pipeline } = require('stream/promises');

const APP_DIR = process.env.SALES_CRM_APP_DIR || '/var/www/sales-zodo-crm';
const BACKEND = path.join(APP_DIR, 'backend');
const KEEP = 30;
const MIN_FREE_BYTES = 1024 ** 3;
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

function requireSpace(dir, needed) {
  const stats = fs.statfsSync(dir);
  if (stats.bavail * stats.bsize < needed + MIN_FREE_BYTES) fail('Not enough free disk space to prepare the backup');
}

function directoryBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += directoryBytes(full);
    else if (entry.isFile()) total += fs.statSync(full, { throwIfNoEntry: false })?.size || 0;
  }
  return total;
}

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
  const work = fs.mkdtempSync(path.join(os.homedir(), '.sales-crm-backup-')); // mode 0700

  async function store(kind, file, name) {
    const key = `backups/${kind}/${name}`;
    const size = fs.statSync(file).size;
    const local = await sha256(fs.createReadStream(file));
    await client.send(new s3.PutObjectCommand({ Bucket: bucket, Key: key, Body: fs.createReadStream(file), ContentLength: size, ContentType: 'application/octet-stream', Metadata: { sha256: local } }));
    const saved = await client.send(new s3.GetObjectCommand({ Bucket: bucket, Key: key }));
    if (await sha256(saved.Body) !== local) {
      await client.send(new s3.DeleteObjectCommand({ Bucket: bucket, Key: key }));
      fail(`${key} did not match the original after upload, so it was removed`);
    }
    const open = await fetch(`${endpoint.replace(/\/$/, '')}/${bucket}/${key}`, { method: 'HEAD' });
    if (open.ok) {
      await client.send(new s3.DeleteObjectCommand({ Bucket: bucket, Key: key }));
      fail('The bucket is readable without a key, so the new copy was removed');
    }
    console.log(`Stored and checked ${key} (${(size / 1024 / 1024).toFixed(1)} MB)`);
    await prune(kind);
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
    const url = new URL(env.DATABASE_URL || fail('DATABASE_URL is missing'));
    const pg = {
      PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
      ...(url.searchParams.get('sslmode') ? { PGSSLMODE: url.searchParams.get('sslmode') } : {}),
    };
    const dump = path.join(work, 'database.dump');
    requireSpace(work, Number(run('psql', ['-XAtc', 'select pg_database_size(current_database())'], pg)));
    run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${dump}`], pg);
    const tables = run('pg_restore', ['--list', dump], {}).split('\n').filter((line) => / TABLE DATA /.test(line)).length;
    if (!tables) fail('The database copy contains no tables');
    console.log(`Database copy holds ${tables} tables`);
    await store('database', dump, `${stamp}.dump`);
    fs.rmSync(dump);

    const uploads = path.resolve(BACKEND, env.UPLOAD_PATH || './uploads');
    if (fs.existsSync(uploads)) {
      requireSpace(work, directoryBytes(uploads));
      const archive = path.join(work, 'uploads.tar.gz');
      // Exit code 1 means a file changed while it was being read, which is normal on a live site.
      run('tar', ['-czf', archive, '-C', path.dirname(uploads), path.basename(uploads)], {}, [0, 1]);
      run('tar', ['-tzf', archive], {});
      await store('uploads', archive, `${stamp}.tar.gz`);
    } else {
      console.log('No uploads folder on this server');
    }
    console.log('Backup complete');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    client.destroy();
  }
}

main().catch((error) => {
  console.error(`Backup failed: ${error.name === 'Error' ? error.message : error.name}`);
  process.exitCode = 1;
});

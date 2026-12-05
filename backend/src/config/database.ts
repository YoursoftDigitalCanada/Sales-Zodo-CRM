import { PrismaClient } from '@prisma/client';
import { config } from './index';
import { logger } from '../common/utils/logger';

/**
 * Prisma's default pool is CPUs×2+1 connections (5 on a 2-CPU host), so a page
 * that fires a dozen API calls queued behind it. Size it explicitly unless the
 * DATABASE_URL already says otherwise (DB_CONNECTION_LIMIT / DB_POOL_TIMEOUT).
 */
function withPoolSettings(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', process.env.DB_CONNECTION_LIMIT || '20');
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', process.env.DB_POOL_TIMEOUT || '20');
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

const prismaClientSingleton = () => {
  const url = withPoolSettings(process.env.DATABASE_URL);
  return new PrismaClient({
    // Logging every query is itself slow; opt in with PRISMA_LOG_QUERIES=1.
    log: config.app.isDevelopment && process.env.PRISMA_LOG_QUERIES === '1'
      ? ['query', 'info', 'warn', 'error']
      : ['warn', 'error'],
    errorFormat: config.app.isDevelopment ? 'pretty' : 'minimal',
    ...(url ? { datasources: { db: { url } } } : {}),
  });
};

declare global {
  // `var` is required for a global namespace augmentation.
  // eslint-disable-next-line no-var
  var prisma: undefined | ReturnType<typeof prismaClientSingleton>;
}

export const prisma = globalThis.prisma ?? prismaClientSingleton();

if (!config.app.isProduction) {
  globalThis.prisma = prisma;
}

// Connection helper
export async function connectDatabase(): Promise<void> {
  const maxAttempts = Math.max(1, config.database.connectRetries);
  const retryDelayMs = Math.max(0, config.database.connectRetryDelayMs);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await prisma.$connect();
      logger.info('✅ Database connected successfully');
      return;
    } catch (error) {
      const isLastAttempt = attempt === maxAttempts;
      logger.error(`❌ Database connection attempt ${attempt}/${maxAttempts} failed`, { error });

      if (isLastAttempt) {
        logger.error(
          'Database unavailable. Ensure PostgreSQL is running and DATABASE_URL is correct.'
        );
        process.exit(1);
      }

      logger.warn(`Retrying database connection in ${retryDelayMs}ms...`);
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
}

// Disconnection helper
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  logger.info('Database disconnected');
}

// Health check
export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

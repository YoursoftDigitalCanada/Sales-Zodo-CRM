# ============================================================================
# Stage 1: Build
# ============================================================================
FROM node:20-bookworm-slim AS builder

WORKDIR /app

# Install dependencies
COPY package*.json ./
COPY prisma ./prisma/

RUN npm ci

# Generate Prisma client
RUN npx prisma generate

# Copy source code
COPY . .

# Build TypeScript
RUN npm run build

# ============================================================================
# Stage 2: Production
# ============================================================================
FROM node:20-bookworm-slim AS production

WORKDIR /app

# Keep the browser cache in a stable shared path across build and runtime users.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Create non-root user
RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs --create-home nodejs

# Copy package files
COPY package*.json ./

# Install production dependencies only
RUN npm ci --only=production

# Keep the existing HTTP health check available on the slim base image.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates wget \
  && rm -rf /var/lib/apt/lists/*

# Install the Chromium revision that matches the locked playwright-core version,
# together with its Debian runtime libraries. Alpine/musl is not supported by
# Playwright's Linux browser builds.
RUN mkdir -p "$PLAYWRIGHT_BROWSERS_PATH" \
  && ./node_modules/.bin/playwright-core install --with-deps chromium

# Copy Prisma schema and generate client
COPY prisma ./prisma/
RUN npx prisma generate

# Copy built application
COPY --from=builder /app/dist ./dist

# Create directories for uploads and logs
RUN mkdir -p uploads logs \
  && chown -R nodejs:nodejs uploads logs "$PLAYWRIGHT_BROWSERS_PATH"

# Switch to non-root user
USER nodejs

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

# Start the application
CMD ["node", "dist/server.js"]

// The worker jobs are global (one process-wide set of queues and timers), so DB test suites that run in parallel workers
// interfere with each other. When a throwaway database is configured for the AI Sales Rep DB tests, run one worker.
const dbTests = Boolean(process.env.AI_REP_QA_DATABASE_URL || process.env.AI_REP_P3_QA_DB);

module.exports = {
  ...(dbTests ? { maxWorkers: 1 } : {}),
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.spec.ts', '**/*.test.ts'],
  setupFiles: ['<rootDir>/tests/env.ts'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  clearMocks: true,
  moduleNameMapper: {
    '^@contracts/(.*)$': '<rootDir>/../packages/contracts/$1',
    '^zod$': '<rootDir>/node_modules/zod',
  },
  modulePathIgnorePatterns: ['<rootDir>/dist'],
  testPathIgnorePatterns: ['/node_modules/'],
};

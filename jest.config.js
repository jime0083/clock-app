// Fix the timezone Jest's workers run in. Must be set here (before
// `ts-jest`/workers are set up) rather than inside a test file or
// jest.setup.js: once a Jest worker process starts, later writes to
// `process.env.TZ` from test code have no effect on `Date` (the local
// timezone is already resolved for that process). Setting it at the top of
// this config file runs in Jest's main process before workers fork, so the
// workers inherit it reliably.
//
// Asia/Tokyo (UTC+9, no DST) is picked deliberately instead of UTC so that
// date/timezone-sensitive tests (e.g. src/__tests__/utils/dateUtils.test.ts)
// actually exercise the local-time-vs-UTC distinction regardless of the
// timezone of the machine/CI running `npm test`. Without this, a regression
// of getLocalYearMonth back to a UTC-based calculation (e.g.
// `date.toISOString().slice(0, 7)`) could silently pass on a host/CI
// configured with TZ=UTC (Problem: found in 30-7 review).
process.env.TZ = 'Asia/Tokyo';

const { defaults: tsjPreset } = require('ts-jest/presets');

module.exports = {
  ...tsjPreset,
  preset: 'react-native',
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.json',
        babelConfig: true,
      },
    ],
    '^.+\\.jsx?$': 'babel-jest',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(react-native|@react-native|@react-navigation|expo|@expo|expo-.*|@unimodules|unimodules|native-base|react-native-.*)/)',
  ],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '\\.(m4a|caf|mp3|wav)$': '<rootDir>/__mocks__/fileMock.js',
  },
  testMatch: ['**/__tests__/**/*.test.ts?(x)', '**/*.test.ts?(x)'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/functions/'],
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/types/**/*',
    '!src/locales/**/*',
  ],
  // 80% coverage is required for the service layer (business logic) only.
  // Screens/hooks/components are UI and are verified via manual/E2E testing
  // (manual-work.txt Work 6.3) rather than unit test coverage.
  coverageThreshold: {
    './src/services/': {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],
  testEnvironment: 'node',
};

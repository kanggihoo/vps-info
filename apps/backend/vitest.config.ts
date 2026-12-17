/**
 * 서버·수집기 테스트 설정.
 * - `npm test`: `src/` 안 소스 옆에 둔 단위 테스트(`*.test.ts`)만 호스트에서 돌린다.
 * - `npm run test:db`: 컨테이너 안에서 `RUN_DB_TESTS=1`로 `tests/`의 DB 통합 테스트(`*.db.test.ts`)까지 돌린다.
 */
import { configDefaults, defineConfig } from 'vitest/config';

const runDatabaseTests = Boolean(process.env.RUN_DB_TESTS);
export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov', 'json-summary'],
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', 'src/test-support/**'],
    },
    include: ['src/**/*.test.ts', ...(runDatabaseTests ? ['tests/**/*.db.test.ts'] : [])],
    exclude: configDefaults.exclude,
    globalSetup: runDatabaseTests ? ['src/test-support/prepare-test-database.ts'] : [],
    // DB 통합 테스트는 같은 테스트 DB를 비우고 채우므로 파일을 하나씩 돌린다.
    fileParallelism: !runDatabaseTests,
  },
});

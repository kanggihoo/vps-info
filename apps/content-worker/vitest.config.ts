/** content-worker 단위 테스트와 변경 코드 커버리지. */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov', 'json-summary'],
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', 'src/test-support/**'],
    },
    include: ['src/**/*.test.ts'],
  },
});

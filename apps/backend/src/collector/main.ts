/**
 * 수집기 진입점. 상주하면서 기한이 된 Feed를 순차로 수집한다(ADR-0004).
 *
 * 사용법:
 * - `node src/collector/main.ts` : 상주 모드
 * - `node src/collector/main.ts --once hn-best` : 해당 Feed만 지금 한 번 수집하고 종료(개발용)
 */
import { startTracing } from '../shared/start-tracing.ts';

// pg의 첫 import 전에 계측을 등록한다.
const stopTracing = startTracing('collector');
const { connectionPool } = await import('../db/database-client.ts');
const { runCollector } = await import('./collector-runner.ts');

try {
  await runCollector(process.argv.slice(2));
} finally {
  try {
    await connectionPool.end();
  } finally {
    await stopTracing?.();
  }
}

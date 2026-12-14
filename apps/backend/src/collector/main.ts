/**
 * 수집기 진입점. 상주하면서 기한이 된 Feed를 순차로 수집한다(ADR-0004).
 *
 * 사용법:
 * - `node src/collector/main.ts` : 상주 모드
 * - `node src/collector/main.ts --once hn-best` : 해당 Feed만 지금 한 번 수집하고 종료(개발용)
 */
import { connectionPool } from '../db/database-client.ts';
import { runCollector } from './collector-runner.ts';

try {
  await runCollector(process.argv.slice(2));
} finally {
  await connectionPool.end();
}

/** 서버 진입점. `/api/*`에 API로 응답하고, 나머지 경로에는 화면 빌드 결과(`apps/web/dist`)를 내려준다. */
import { startTracing } from '../shared/start-tracing.ts';

// pg의 첫 import 전에 계측을 등록한다.
const stopTracing = startTracing('app');
const { connectionPool } = await import('../db/database-client.ts');
const { buildServer } = await import('./build-server.ts');

const server = await buildServer({ logger: true });

async function stopServer() {
  try {
    await server.close();
    await connectionPool.end();
  } finally {
    await stopTracing?.();
  }
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    stopServer().catch((error: unknown) => {
      server.log.error({ err: error }, '서버 종료에 실패했습니다.');
      process.exitCode = 1;
    });
  });
}

await server.listen({ host: '0.0.0.0', port: 8000 });

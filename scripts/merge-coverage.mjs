/** workspace별 lcov 경로를 repo 상대 경로로 합친다. 테스트는 다시 실행하지 않는다. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const source = process.argv[2] ?? '.';
const workspaces = ['apps/backend', 'apps/web', 'apps/llm', 'apps/content-worker', 'packages/reader'];
const reports = workspaces.map((workspace) => {
  const path = join(source, workspace, 'coverage/lcov.info');
  const lcov = readFileSync(path, 'utf8');
  if (!/^SF:.+/m.test(lcov) || !/^DA:\d+,\d+/m.test(lcov) || !/end_of_record\s*$/.test(lcov)) {
    throw new Error(`Invalid coverage report: ${path}`);
  }
  return lcov.replace(/^SF:(.+)$/gm, (_, file) => `SF:${workspace}/${file}`);
});
mkdirSync('coverage', { recursive: true });
writeFileSync('coverage/lcov.info', reports.join('\n'));
console.log('coverage/lcov.info: merged backend, web, llm, content-worker, reader');

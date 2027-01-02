/** CI는 내려받은 lcov만 사용하고, 로컬은 원래 workspace 경로를 사용한다. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const merge = resolve('scripts/merge-coverage.mjs');
const { workspaces } = JSON.parse(readFileSync('package.json', 'utf8'));
const covered = globSync(workspaces).filter((dir) =>
  JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).scripts?.['test:coverage']);
const sample = 'SF:src/main.ts\nDA:1,1\nend_of_record\n';

test('로컬과 별도 artifact 디렉터리에서 모든 Coverage workspace의 경로를 보존한다', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'merge-coverage-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [merge, ...args], { cwd, encoding: 'utf8' });
  const output = join(cwd, 'coverage/lcov.info');
  const remote = join(cwd, 'artifacts');
  for (const root of [cwd, remote]) {
    for (const dir of covered) {
      const path = join(root, dir, 'coverage');
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, 'lcov.info'), sample);
    }
    const result = root === cwd ? run() : run(remote);
    assert.equal(result.status, 0, result.stderr);
    const files = readFileSync(output, 'utf8').split('\n').filter((line) => line.startsWith('SF:'));
    assert.deepEqual(files.sort(), covered.map((dir) => `SF:${dir.replaceAll('\\', '/')}/src/main.ts`).sort());
  }

  // 로컬에 정상 파일이 남아 있어도 artifact의 누락·빈 파일·불완전한 기록은 실패해야 한다.
  const report = join(remote, 'packages/reader/coverage/lcov.info');
  rmSync(report);
  assert.equal(run(remote).status, 1);
  for (const invalid of ['', 'SF:src/main.ts\nend_of_record\n', 'SF:src/main.ts\nDA:1,1\n']) {
    writeFileSync(report, invalid);
    assert.equal(run(remote).status, 1);
  }
});

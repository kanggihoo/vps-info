/** 임시 Git 저장소에서 Floor guard의 차단·누락 방지·redaction 계약을 검사한다. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const guard = resolve('scripts/floor-guard.mjs');
function repository(run) {
  const cwd = mkdtempSync(join(tmpdir(), 'floor-guard-test-'));
  // The message file lives outside the repository, or the guard would see it as an untracked file.
  const messageDir = mkdtempSync(join(tmpdir(), 'floor-guard-message-'));
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  const write = (path, text) => writeFileSync(join(cwd, path), text);
  try {
    git('init', '-b', 'main'); git('config', 'user.name', 'Guard Test'); git('config', 'user.email', 'guard@example.invalid');
    write('app.ts', 'export const value = 1;\n');
    write('app.test.ts', 'expect(value).toBe(1);\n');
    write('CONSTRAINTS.md', '| Coverage | >= 80% |\n');
    git('add', '.'); git('commit', '-m', 'baseline');
    const check = (base = 'HEAD', ...extra) => spawnSync(process.execPath, [guard, '--base', base, ...extra], { cwd, encoding: 'utf8' });
    const message = (text) => { const path = join(messageDir, 'COMMIT_EDITMSG'); writeFileSync(path, text); return path; };
    // Commits the working tree on a branch, so `check('main')` sees it as committed work with a message.
    const commitOnBranch = (text) => { git('checkout', '-b', 'feature'); git('add', '-A'); git('commit', '-m', text); };
    run({ git, write, check, cwd, message, commitOnBranch });
  } finally { rmSync(cwd, { recursive: true, force: true }); rmSync(messageDir, { recursive: true, force: true }); }
}

test('변경이 없으면 0, 비교할 수 없는 base는 2', () => repository(({ check }) => {
  assert.equal(check().status, 0);
  assert.equal(check('missing-ref').status, 2);
}));
test('staged suppression과 untracked stub을 탐지하고 내용은 출력하지 않는다', () => repository(({ write, git, check }) => {
  write('app.ts', '// @ts-ignore sensitive-marker\nexport const value = 1;\n'); git('add', 'app.ts');
  write('new.ts', 'throw new Error("Not implemented sensitive-marker");\n');
  const result = check();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /silenced-checker/);
  assert.match(result.stderr, /unfinished-work/);
  assert.ok(!result.stderr.includes('sensitive-marker'));
}));
test('test skip·파일 삭제·assertion 제거를 탐지한다', () => {
  repository(({ write, check }) => { write('new.test.ts', 'it.skip("example", () => {});\n'); assert.match(check().stderr, /test-made-easier/); });
  repository(({ cwd, check }) => { rmSync(join(cwd, 'app.test.ts')); assert.match(check().stderr, /test-deleted/); });
  repository(({ write, check }) => { write('app.test.ts', 'const value = 1;\n'); assert.match(check().stderr, /assertion-removed/); });
});
test('coverage 완화와 새 예외는 실패하고 강화는 통과한다', () => {
  repository(({ write, check }) => { write('CONSTRAINTS.md', '| Coverage | >= 50% |\n'); assert.match(check().stderr, /threshold-loosened/); });
  repository(({ write, check }) => { write('CONSTRAINTS.md', '| Coverage | >= 90% |\n'); assert.equal(check().status, 0); });
  repository(({ write, check }) => { write('CONSTRAINTS.md', '| Coverage | >= 80% |\n| W1 | temporary |\n'); assert.match(check().stderr, /new-exception/); });
  repository(({ write, check }) => { write('CONSTRAINTS.md', '기준 없음\n'); assert.match(check().stderr, /rule-removed/); });
});

test('1 MiB를 넘는 tracked diff도 잘리지 않고 검사한다', () => repository(({ write, git, check }) => {
  write('large.md', 'large documentation line\n'.repeat(100_000));
  git('add', 'large.md');
  const result = check();
  assert.equal(result.status, 0, result.stderr);
}));

const output = (result) => result.stdout + result.stderr;
const THREE = 'expect(a).toBe(1);\nexpect(b).toBe(2);\nexpect(c).toBe(3);\n';

test('assertion 줄 수가 같은 교체는 통과한다', () => repository(({ write, check }) => {
  // interface가 바뀌어 expect 줄을 고친 정당한 리팩터링: 한 줄 삭제, 한 줄 추가.
  write('app.test.ts', "expect(result).toEqual({ status: 'success', value: 1 });\n");
  assert.equal(check().status, 0, output(check()));
}));
test('assertion이 줄어든 교체는 탐지하고, 늘거나 같으면 통과한다', () => {
  repository(({ write, git, check }) => {
    write('app.test.ts', THREE); git('add', '.'); git('commit', '-m', 'three assertions');
    write('app.test.ts', 'expect(a).toBe(1);\n'); // 3 -> 1
    assert.match(check().stderr, /assertion-removed/);
  });
  repository(({ write, git, check }) => {
    write('app.test.ts', THREE); git('add', '.'); git('commit', '-m', 'three assertions');
    write('app.test.ts', 'expect(x).toBe(1);\nexpect(y).toBe(2);\n'); // 3 -> 2
    assert.match(check().stderr, /assertion-removed/);
  });
  repository(({ write, git, check }) => {
    write('app.test.ts', THREE); git('add', '.'); git('commit', '-m', 'three assertions');
    write('app.test.ts', 'expect(w).toBe(1);\nexpect(x).toBe(2);\nexpect(y).toBe(3);\nexpect(z).toBe(4);\n'); // 3 -> 4
    assert.equal(check().status, 0);
  });
});
test('한 테스트 파일의 감소는 다른 기존 파일의 증가로 상쇄되지 않는다', () => repository(({ write, git, check }) => {
  write('other.test.ts', 'expect(o).toBe(1);\n'); git('add', '.'); git('commit', '-m', 'other test');
  write('app.test.ts', 'const value = 1;\n'); // -1
  write('other.test.ts', 'expect(o).toBe(1);\nexpect(p).toBe(2);\nexpect(q).toBe(3);\n'); // +2
  const result = check();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /assertion-removed\] app\.test\.ts/);
}));
test('테스트 파일 이동은 통과하고, 이동하며 assertion이 줄거나 새 테스트가 없으면 탐지한다', () => {
  repository(({ cwd, write, check }) => { // 이동: 삭제 + untracked 추가
    rmSync(join(cwd, 'app.test.ts'));
    mkdirSync(join(cwd, 'moved'));
    write('moved/app.test.ts', 'expect(value).toBe(1);\n');
    assert.equal(check().status, 0, output(check()));
  });
  repository(({ git, write, check }) => { // 이동하며 내용도 고침: git이 rename으로 본다
    git('mv', 'app.test.ts', 'renamed.test.ts');
    write('renamed.test.ts', 'expect(result).toEqual({ value: 1 });\n');
    assert.equal(check().status, 0, output(check()));
  });
  repository(({ cwd, write, git, check }) => { // 3개를 지우고 1개만 옮김
    write('multi.test.ts', THREE); git('add', '.'); git('commit', '-m', 'multi');
    rmSync(join(cwd, 'multi.test.ts'));
    write('moved.test.ts', 'expect(a).toBe(1);\n');
    const result = check();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /test-deleted\] multi\.test\.ts/);
  });
  repository(({ cwd, check }) => { // 새 테스트 파일 없이 삭제
    rmSync(join(cwd, 'app.test.ts'));
    assert.match(check().stderr, /test-deleted/);
  });
  repository(({ cwd, write, check }) => { // 테스트가 아닌 새 파일은 이동으로 치지 않는다
    rmSync(join(cwd, 'app.test.ts'));
    write('notes.ts', 'expect(value).toBe(1);\n');
    assert.match(check().stderr, /test-deleted/);
  });
});

test('Floor-Reviewed trailer는 그 파일의 assertion-removed만 통과시키고 reviewed로 보여 준다', () => {
  repository(({ write, git, check, commitOnBranch }) => {
    write('multi.test.ts', THREE); git('add', '.'); git('commit', '-m', 'multi');
    write('app.test.ts', 'const value = 1;\n');
    write('multi.test.ts', 'expect(a).toBe(1);\n');
    commitOnBranch('약화\n\nFloor-Reviewed: app.test.ts');
    const result = check('main');
    assert.equal(result.status, 1, output(result));
    assert.match(result.stderr, /assertion-removed\] multi\.test\.ts\n/); // trailer 없는 파일은 그대로
    assert.match(result.stderr, /assertion-removed\] app\.test\.ts \(reviewed\)/);
    assert.ok(!/\[assertion-removed\] app\.test\.ts\n/.test(result.stderr)); // 줄 끝에 (reviewed)가 없는 항목은 없다
  });
  repository(({ write, check, commitOnBranch }) => {
    write('app.test.ts', 'const value = 1;\n');
    commitOnBranch('약화\n\nFloor-Reviewed: app.test.ts');
    const result = check('main');
    assert.equal(result.status, 0, output(result));
    assert.match(result.stdout, /assertion-removed\] app\.test\.ts \(reviewed\)/); // 조용히 사라지지 않는다
  });
});
test('Floor-Reviewed trailer는 test-deleted도 통과시키지만 다른 경로·다른 규칙은 통과시키지 않는다', () => {
  repository(({ cwd, check, commitOnBranch }) => {
    rmSync(join(cwd, 'app.test.ts'));
    commitOnBranch('삭제\n\nFloor-Reviewed: app.test.ts');
    const result = check('main');
    assert.equal(result.status, 0, output(result));
    assert.match(result.stdout, /test-deleted\] app\.test\.ts \(reviewed\)/);
  });
  repository(({ write, check, commitOnBranch }) => { // 다른 경로
    write('app.test.ts', 'const value = 1;\n');
    commitOnBranch('약화\n\nFloor-Reviewed: other.test.ts');
    assert.match(check('main').stderr, /assertion-removed\] app\.test\.ts\n/);
  });
  repository(({ write, check, commitOnBranch }) => { // 같은 파일의 다른 규칙, 같은 경로의 비테스트 규칙
    write('app.test.ts', 'it.skip("x", () => {});\n// @ts-ignore\n');
    write('app.ts', '// @ts-ignore\nexport const value = 1;\n');
    commitOnBranch('약화\n\nFloor-Reviewed: app.test.ts\nFloor-Reviewed: app.ts');
    const result = check('main');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /test-made-easier\] app\.test\.ts\n/);
    assert.match(result.stderr, /silenced-checker\] app\.test\.ts\n/);
    assert.match(result.stderr, /silenced-checker\] app\.ts\n/);
    assert.match(result.stderr, /assertion-removed\] app\.test\.ts \(reviewed\)/);
  });
  repository(({ write, check, commitOnBranch }) => { // trailer가 아닌 본문 속 문구
    write('app.test.ts', 'const value = 1;\n');
    commitOnBranch('약화 (Floor-Reviewed: app.test.ts 라고 쓰지 않았다)');
    assert.equal(check('main').status, 1);
  });
});
test('--message-file의 trailer를 commit 전에도 읽는다', () => {
  repository(({ write, check, message }) => {
    write('app.test.ts', 'const value = 1;\n');
    assert.equal(check('HEAD', '--message-file', message('fix: 약화\n\nFloor-Reviewed: app.test.ts\n')).status, 0);
    assert.equal(check('HEAD', '--message-file', message('fix: 약화\n')).status, 1);
    assert.equal(check('HEAD', '--message-file', message('fix\n\nFloor-Reviewed: other.test.ts\n')).status, 1);
    // git이 commit 메시지 편집기에 넣는 주석과 scissors 아래는 메시지가 아니다.
    assert.equal(check('HEAD', '--message-file', message('fix\n# Floor-Reviewed: app.test.ts\n')).status, 1);
    assert.equal(check('HEAD', '--message-file', message('fix\n# ------------------------ >8 ------------------------\nFloor-Reviewed: app.test.ts\n')).status, 1);
  });
  repository(({ write, check, message }) => { // 다른 규칙은 통과시키지 않는다
    write('app.ts', '// @ts-ignore\n');
    assert.equal(check('HEAD', '--message-file', message('fix\n\nFloor-Reviewed: app.ts\n')).status, 1);
  });
  repository(({ check }) => { // 읽을 수 없는 파일, 값이 없는 옵션은 성공이 아니라 실행 실패
    assert.equal(check('HEAD', '--message-file', '/nonexistent/COMMIT_EDITMSG').status, 2);
    assert.equal(check('HEAD', '--message-file').status, 2);
  });
});

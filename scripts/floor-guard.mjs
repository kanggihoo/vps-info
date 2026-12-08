#!/usr/bin/env node
// floor-guard.mjs — diff-scoped enforcement of the CONSTRAINTS.md floor.
// Usage: node floor-guard.mjs [--base <ref>] [--message-file <path>]   (default base: origin/main)
//   --message-file: a commit message still being written (the commit-msg hook passes it), read for
//   `Floor-Reviewed: <path>` trailers in addition to the commits between the merge base and HEAD.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// An option with no value is a usage error, not a default: exit 2 instead of guessing.
const option = (name, fallback) => {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  const value = process.argv[i + 1];
  if (value === undefined || value.startsWith('--')) { console.error('floor-guard: ' + name + ' needs a value'); process.exit(2); }
  return value;
};
const base = option('--base', 'origin/main');
// Resolved before the chdir below, so a relative path means what the caller meant.
const messageFile = option('--message-file', null);
const messageFilePath = messageFile === null ? null : resolve(messageFile);

// `git diff --no-index` exits 1 whenever the two sides differ, which is the normal case for a
// new file, so that output is kept. Any other failure is null, and null never reads as clean.
const git = (args, { diffExit = false } = {}) => {
  try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }); }
  catch (e) { return diffExit && e.status === 1 && typeof e.stdout === 'string' ? e.stdout : null; }
};
const bail = (msg) => { console.error('floor-guard: ' + msg); process.exit(2); };

// Run from the top of the work tree. `git ls-files` lists only the current directory's subtree,
// relative to it, so a guard started in a subfolder would miss untracked files elsewhere and name
// the rest differently from `git diff`, which always covers the whole tree.
const top = git(['rev-parse', '--show-toplevel'])?.trim();
if (!top) bail('not inside a git work tree');
process.chdir(top);

// Merge base; bail to exit 2 rather than pretending a shallow/rootless clone is clean.
const mergeBase = git(['merge-base', base, 'HEAD'])?.trim();
if (!mergeBase) bail('no merge base against ' + base);

// Floor-Reviewed trailers: a reviewer has looked at that file's assertion-removed / test-deleted
// finding. Read from the commits being checked and from the message being written. Only those two
// rules can be reviewed; the trailer is a claim anyone can type, so reviewers confirm it in the PR.
const commitMessages = git(['log', '--format=%B', mergeBase + '..HEAD']);
if (commitMessages === null) bail('could not read commit messages after ' + mergeBase);
let draftMessage = '';
if (messageFilePath !== null) {
  try { draftMessage = readFileSync(messageFilePath, 'utf8'); }
  catch { bail('could not read message file ' + messageFile); }
  // Same cleanup as git's default: drop everything from the scissors line on, then `#` comment lines.
  draftMessage = draftMessage.split(/^# -+ >8 -+$/m)[0].split(/\r?\n/).filter((line) => !line.startsWith('#')).join('\n');
}
const reviewedPaths = new Set();
for (const line of (commitMessages + '\n' + draftMessage).split(/\r?\n/)) {
  const m = /^Floor-Reviewed:[ \t]*(\S.*?)[ \t]*$/i.exec(line);
  if (m) reviewedPaths.add(m[1].replace(/^\.\//, ''));
}

// Unified diff plus untracked files (git diff alone cannot see new files).
const tracked = git(['diff', '--unified=0', mergeBase, '--']);
if (tracked === null) bail('could not diff against ' + mergeBase);
const untrackedFiles = git(['ls-files', '--others', '--exclude-standard']);
if (untrackedFiles === null) bail('could not list untracked files');
const untracked = untrackedFiles.split('\n').filter(Boolean).map((f) => {
  const d = git(['diff', '--no-index', '--unified=0', '/dev/null', f], { diffExit: true });
  if (d === null) bail('could not diff untracked file ' + f);
  return d;
}).join('\n');
const diff = tracked + '\n' + untracked;

// Walk the diff. `---` and `+++` are file headers only between a file's `diff` line and its first
// `@@` hunk; inside a hunk every line is content, so an added `++i` (shown as `+++i`) or a removed
// `-- comment` is a change, not a header. Both headers name the file, so a deletion
// (`+++ /dev/null`) keeps its name.
const added = [], removed = [], deleted = [], created = [];
const pathOf = (s) => s.replace(/^[ab]\//, '');
let file = '', oldFile = '', inHeader = false;
for (const line of diff.split('\n')) {
  if (line.startsWith('diff ')) { inHeader = true; oldFile = ''; }
  else if (line.startsWith('@@')) inHeader = false;
  else if (inHeader) {
    if (line.startsWith('--- ')) oldFile = pathOf(line.slice(4));
    else if (line.startsWith('+++ ')) {
      const newFile = pathOf(line.slice(4));
      file = newFile === '/dev/null' ? oldFile : newFile;
      if (newFile === '/dev/null') deleted.push(file);
      if (oldFile === '/dev/null') created.push(file);
    }
  }
  else if (line.startsWith('+')) added.push({ file, text: line.slice(1) });
  else if (line.startsWith('-')) removed.push({ file, text: line.slice(1) });
}

// 예외 경로도 저장소에 기록한다. 각 줄은 repo 상대 경로 하나(정확히 일치)다.
const ignoredPaths = existsSync('.constraintsignore')
  ? new Set(readFileSync('.constraintsignore', 'utf8').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#')))
  : new Set();
const isSource = (file) => /\.(?:[cm]?[jt]sx?|py|sh)$/.test(file);
const findings = [];
// Only a test losing assertions can be reviewed. Every other rule ignores the trailer.
const REVIEWABLE = new Set(['assertion-removed', 'test-deleted']);
const flag = (rule, f) => {
  if (!ignoredPaths.has(f)) findings.push({ rule, file: f, reviewed: REVIEWABLE.has(rule) && reviewedPaths.has(f) });
};
const isTest = (f) => /\.(test|spec)\.|_test\.|test_/.test(f);
const isConstraints = (f) => /CONSTRAINTS\.md$/.test(f);

// 1. Silenced checker — extend this list for your ecosystem.
const SUPPRESSIONS = /@ts-ignore|@ts-nocheck|eslint-disable|biome-ignore|oxlint-disable|c8 ignore|v8 ignore|# *noqa|# *type: *ignore|istanbul ignore|nosemgrep|gitleaks:allow|Stryker disable/;
// 4. Unfinished work.
const STUBS = /throw new (Error|NotImplemented).*[Nn]ot implemented|catch\s*\(\w*\)\s*\{\s*\}|catch\s*\{\s*\}|\bTODO\b|\bpass\s*# *stub/;
// 2. A test made easier (added skips).
const SKIPS = /\.(skip|todo)\b|\bxit\(|\bxdescribe\(|@pytest\.mark\.skip|t\.Skip\(/;

for (const { file, text } of added) {
  if (isSource(file) && SUPPRESSIONS.test(text)) flag('silenced-checker', file, text);
  if (isSource(file) && STUBS.test(text)) flag('unfinished-work', file, text);
  if (isTest(file) && SKIPS.test(text)) flag('test-made-easier', file, text);
  if (isConstraints(file) && /^\| *(W|E)\d+ *\|/.test(text)) flag('new-exception', file, text);
}

// 2b. A test file deleted, or assertions removed from a test file that still exists. The unit is the
// net count of assertion lines, not the line: rewriting `expect(n).toBe(2)` into
// `expect(r).toEqual({ inserted: 2 })` after an interface change removes one line and adds one, so
// nothing is lost. The count cannot tell a weaker assertion from an equal one on the same line count
// (`expect(true).toBe(true)`); that stays with review. When unsure, report.
const isAssertion = (t) => /\b(expect|assert|should)\b/.test(t);
const countAssertions = (lines) => {
  const counts = new Map();
  for (const { file, text } of lines) {
    if (isTest(file) && isAssertion(text)) counts.set(file, (counts.get(file) ?? 0) + 1);
  }
  return counts;
};
const addedAssertions = countAssertions(added), removedAssertions = countAssertions(removed);
const sumOf = (counts, files) => files.reduce((total, f) => total + (counts.get(f) ?? 0), 0);

// A file that still exists: report only when it ends with fewer assertion lines than it began with.
for (const [f, removedCount] of removedAssertions) {
  if (!deleted.includes(f) && removedCount > (addedAssertions.get(f) ?? 0)) flag('assertion-removed', f);
}
// Deleted test files are a move when the test files created in the same diff hold at least as many
// assertions as the deleted ones, pooled. At least one test file must have been created, so deleting
// a file whose assertions the guard cannot see is still reported. If the pool falls short, every
// deleted test file is reported: the guard cannot say which one lost its assertions.
const deletedTests = deleted.filter(isTest), createdTests = created.filter(isTest);
const movedAway = createdTests.length > 0 && sumOf(addedAssertions, createdTests) >= sumOf(removedAssertions, deletedTests);
if (!movedAway) for (const f of deletedTests) flag('test-deleted', f);

// 1b/2c. A rule in CONSTRAINTS.md weakened or removed. A rule is a floor bullet or a table row,
// identified by the bullet's text before its first colon or by the row's first cell. Each number
// carries a direction read from the words around it: a minimum (>=, at least, must not fall) is
// loosened by going down, a maximum (<=, at most, under, must not grow) by going up. A number whose
// direction cannot be read is reported whenever it changes, because the guard cannot tell
// tightening from loosening and staying quiet is the wrong default. Numbers are paired within
// their direction (the first minimum with the first minimum, and so on), so a number added
// elsewhere in the text does not shift the pairing; a threshold with no counterpart after the
// edit was removed, and an added one tightens.
const ruleKey = (t) => {
  const s = t.trim();
  if (s.startsWith('|')) return s.split('|').map((c) => c.trim()).filter(Boolean)[0] ?? '';
  if (/^[-*] /.test(s)) return s.slice(2).split(':')[0].trim();
  return null; // prose, headings, dates: not a rule
};
const isException = (t) => /^\| *(W|E)\d+ *\|/.test(t.trim());
const MIN_BEFORE = /(>=|>|≥|at least|minimum|\bmin\b|no less than|not fall|not drop)\s*$/;
const MAX_BEFORE = /(<=|<|≤|at most|maximum|\bmax\b|no more than|under|below|not grow|not exceed)\s*$/;
const MIN_AFTER = /^\s*\S*\s*(or more|or higher|must not fall|must not drop)/;
const MAX_AFTER = /^\s*\S*\s*(or less|or lower|must not grow|must not exceed)/;
const thresholds = (t) => {
  const out = [], re = /\d+(?:\.\d+)?/g;
  let m;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
    const dir = MIN_BEFORE.test(before) || MIN_AFTER.test(after) ? 'min'
      : MAX_BEFORE.test(before) || MAX_AFTER.test(after) ? 'max' : null;
    out.push({ n: Number(m[0]), dir });
  }
  return out;
};
const removedRules = removed.filter((l) => isConstraints(l.file) && ruleKey(l.text) !== null);
const addedRules = added.filter((l) => isConstraints(l.file) && ruleKey(l.text) !== null);
for (const r of removedRules) {
  const a = addedRules.find((x) => ruleKey(x.text) === ruleKey(r.text));
  if (!a) {
    if (!isException(r.text)) flag('rule-removed', r.file, r.text); // dropping an exception tightens: silent
    continue;
  }
  const before = thresholds(r.text), after = thresholds(a.text);
  let verdict = null;
  for (const dir of ['min', 'max', null]) {
    const was = before.filter((x) => x.dir === dir), now = after.filter((x) => x.dir === dir);
    was.forEach((b, i) => {
      const n = now[i];
      if (verdict) return;
      if (!n) verdict = 'threshold-removed';
      else if (n.n === b.n) return;
      else if (dir === 'min' ? n.n < b.n : dir === 'max' ? n.n > b.n : true) {
        verdict = dir ? 'threshold-loosened' : 'threshold-changed';
      }
    });
  }
  if (verdict) flag(verdict, r.file, r.text + '  ->  ' + a.text);
}

const unreviewed = findings.filter((f) => !f.reviewed), reviewed = findings.filter((f) => f.reviewed);
// A reviewed finding is never dropped silently: it is listed, with the trailer that cleared it.
const listReviewed = (print) => {
  print('floor-guard: ' + reviewed.length + ' reviewed by a Floor-Reviewed trailer (confirm the trailer in the PR):');
  for (const f of reviewed) print(`  [${f.rule}] ${f.file} (reviewed)`);
};
if (unreviewed.length === 0) {
  if (reviewed.length === 0) console.log('floor-guard: clean');
  else { console.log('floor-guard: clean except reviewed findings'); listReviewed(console.log); }
  process.exit(0);
}
console.error('floor-guard: ' + unreviewed.length + ' floor violation(s):');
for (const f of unreviewed) console.error(`  [${f.rule}] ${f.file}`);
if (reviewed.length > 0) listReviewed(console.error);
if (unreviewed.some((f) => f.rule === 'rule-removed')) {
  console.error('\nA rule-removed finding can also mean the rule\'s label changed: rename a rule in one commit and change its thresholds in another.');
}
if (unreviewed.some((f) => f.rule === 'threshold-removed')) {
  console.error('\nA threshold-removed finding can also mean a number gained or lost its direction words (">= 80%" becoming "80%", or the reverse): compare the two lines before assuming a threshold was deleted.');
}
console.error('\nEach is a move that lowers the bar. Fix the code, or route it through a tracked exception.');
if (unreviewed.some((f) => REVIEWABLE.has(f.rule))) {
  console.error('If you reviewed an assertion-removed / test-deleted finding, add this trailer to a commit message: Floor-Reviewed: <repo-relative path>');
}
process.exit(1);

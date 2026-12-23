/** 지정한 체크아웃의 CLI를 PATH에 연결한다. 다른 프로그램이나 디렉터리는 덮어쓰지 않는다. */
import { existsSync, lstatSync, mkdirSync, readlinkSync, renameSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = join(root, 'apps/content-worker/bin/vps-info');
const directory = process.env.VPS_INFO_BIN_DIR || join(homedir(), '.local/bin');
const link = join(directory, 'vps-info');
const branch = execFileSync('git', ['-C', root, 'branch', '--show-current'], { encoding: 'utf8' }).trim();
if (branch !== 'main' && !process.env.VPS_INFO_BIN_DIR) throw new Error('전역 설치는 main 체크아웃에서 실행하세요.');
mkdirSync(directory, { recursive: true });
const current = lstatSync(link, { throwIfNoEntry: false });
if (current && (!current.isSymbolicLink() || !resolve(dirname(link), readlinkSync(link)).endsWith('/apps/content-worker/bin/vps-info'))) {
  throw new Error('기존 vps-info 명령을 보존했습니다.');
}
if (!existsSync(target)) throw new Error('CLI 실행 파일이 없습니다.');
const temp = link + '.' + process.pid;
symlinkSync(target, temp);
renameSync(temp, link);
console.log(link + ' → ' + target);

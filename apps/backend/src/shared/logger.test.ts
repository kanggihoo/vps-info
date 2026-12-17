import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './logger.ts';

describe('createLogger', () => {
  it('level을 문자열로, time을 epoch 밀리초로, err를 직렬화해 한 줄 JSON으로 쓴다', () => {
    const lines: string[] = [];
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(...String(chunk).trim().split('\n'));
        callback();
      },
    });
    const testLogger = createLogger(destination);

    testLogger.info({ feedId: 'geeknews' }, '수집기 시작');
    testLogger.error({ err: new Error('boom'), headers: { authorization: 'Bearer tok' } }, '수집 실패');

    expect(lines).toHaveLength(2);
    const infoRecord = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(infoRecord.level).toBe('info');
    expect(typeof infoRecord.time).toBe('number');
    expect(infoRecord.msg).toBe('수집기 시작');
    expect(infoRecord.feedId).toBe('geeknews');
    expect(infoRecord.pid).toBeUndefined();

    const errorRecord = JSON.parse(lines[1]) as { level: string; err: { type: string; message: string }; headers: { authorization: string } };
    expect(errorRecord.level).toBe('error');
    expect(errorRecord.err).toMatchObject({ type: 'Error', message: 'boom' });
    expect(errorRecord.headers.authorization).toBe('[REDACTED]');
  });
});

/** 원문 가져오기가 내부망 주소로 연결하지 않고, 크기 제한을 지키는지 검사한다. 내부망 자리에는 이 테스트가 띄운 로컬 서버를 쓴다. */
import * as dns from 'node:dns';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as undici from 'undici';
import { fetchOriginalBytes, fetchOriginalPage } from './original-page.ts';

// 기본은 진짜 구현이다. 외부 사이트의 응답이 필요한 테스트만 한 번씩 바꿔 넣는다.
vi.mock('undici', async (importOriginal) => {
  const original = await importOriginal<typeof import('undici')>();
  return { ...original, request: vi.fn(original.request) };
});
vi.mock('node:dns', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:dns')>();
  return { ...original, lookup: vi.fn(original.lookup) };
});

let internalServer: Server;
let port: number;
let internalRequestCount = 0;

beforeAll(async () => {
  internalServer = createServer((_request, response) => {
    internalRequestCount += 1;
    response.end('INTERNAL');
  });
  await new Promise<void>((resolve) => { internalServer.listen(0, resolve); });
  port = (internalServer.address() as AddressInfo).port;
});
beforeEach(() => {
  internalRequestCount = 0;
  vi.mocked(undici.request).mockClear();
});
afterAll(() => new Promise((resolve) => { internalServer.close(resolve); }));

/** 외부 사이트의 다음 응답 하나를 정한다. */
function respondOnce(statusCode: number, headers: Record<string, string>, chunks: Buffer[] = []) {
  const body = Object.assign((async function* () { yield* chunks; })(), { destroy: vi.fn() });
  vi.mocked(undici.request).mockResolvedValueOnce({ statusCode, headers, body } as unknown as Awaited<ReturnType<typeof undici.request>>);
  return body;
}

describe('fetchOriginalPage 내부망 차단 (ADR-0011)', () => {
  it.each(['127.0.0.1', '0.0.0.0', 'localhost', '2130706433', '[::1]', '[::]', '[::ffff:127.0.0.1]'])('%s로는 요청하지 않는다', async (host) => {
    await expect(fetchOriginalPage(`http://${host}:${port}/`)).rejects.toMatchObject({ reason: 'unreachable' });
    expect(undici.request).not.toHaveBeenCalled();
    expect(internalRequestCount).toBe(0);
  });

  it('http·https가 아닌 주소는 요청하지 않는다', async () => {
    await expect(fetchOriginalPage('file:///etc/passwd')).rejects.toMatchObject({ reason: 'unreachable' });
    expect(undici.request).not.toHaveBeenCalled();
  });

  it('외부 사이트가 내부망으로 리다이렉트하면 따라가지 않는다', async () => {
    respondOnce(302, { location: `http://127.0.0.1:${port}/` });
    await expect(fetchOriginalPage('https://example.com/a')).rejects.toMatchObject({ reason: 'unreachable' });
    expect(undici.request).toHaveBeenCalledTimes(1);
    expect(internalRequestCount).toBe(0);
  });

  it('이름이 내부망 주소로 풀리면 연결하지 않는다', async () => {
    vi.mocked(dns.lookup).mockImplementationOnce(((_hostname: string, options: { all?: boolean }, callback: (...result: unknown[]) => void) => {
      if (options.all) callback(null, [{ address: '127.0.0.1', family: 4 }]);
      else callback(null, '127.0.0.1', 4);
    }) as unknown as typeof dns.lookup);
    await expect(fetchOriginalPage(`http://internal.example:${port}/`)).rejects.toMatchObject({ reason: 'unreachable' });
    expect(dns.lookup).toHaveBeenCalledWith('internal.example', expect.anything(), expect.anything());
    expect(internalRequestCount).toBe(0);
  });
});

describe('fetchOriginalPage 응답', () => {
  it('리다이렉트를 따라간 주소와 본문을 준다', async () => {
    respondOnce(301, { location: '/b' });
    respondOnce(200, { 'content-type': 'text/html; charset=utf-8' }, [Buffer.from('<p>본문</p>')]);
    expect(await fetchOriginalPage('https://example.com/a')).toEqual({ status: 200, contentType: 'text/html; charset=utf-8', html: '<p>본문</p>', finalUrl: 'https://example.com/b' });
  });

  it('크기를 알리지 않은 본문도 5MB를 넘으면 끊는다', async () => {
    const body = respondOnce(200, { 'content-type': 'text/html' }, [Buffer.alloc(3 * 1024 * 1024), Buffer.alloc(3 * 1024 * 1024)]);
    await expect(fetchOriginalPage('https://example.com/large')).rejects.toMatchObject({ reason: 'too-large' });
    expect(body.destroy).toHaveBeenCalled();
  });
});

it('원문이 참조한 바이너리의 HTTP 상태도 사이트 장애 판정에 전달한다', async () => {
  respondOnce(503, {});
  await expect(fetchOriginalBytes('https://example.org/body.bin')).rejects.toMatchObject({ reason: 'upstream-status', httpStatus: 503 });
});

it('여섯 번째 리다이렉트에서 중단한다', async () => {
  for (let index = 1; index <= 6; index++) respondOnce(302, { location: '/' + index });
  await expect(fetchOriginalPage('https://example.org/0')).rejects.toMatchObject({ reason: 'unreachable', message: '리다이렉트가 5번을 넘습니다' });
  expect(undici.request).toHaveBeenCalledTimes(6);
});

it('15초 제한이 지나면 timeout으로 분류한다', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort());
  try {
    vi.mocked(undici.request).mockRejectedValueOnce(new Error('aborted'));
    await expect(fetchOriginalPage('https://example.org/slow')).rejects.toMatchObject({ reason: 'timeout' });
    expect(timeout).toHaveBeenCalledWith(15_000);
  } finally {
    timeout.mockRestore();
  }
});

/** 원문 가져오기가 내부망 주소로 연결하지 않고, 크기 제한을 지키는지 검사한다. 내부망 자리에는 이 테스트가 띄운 로컬 서버를 쓴다. */
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import * as dns from 'node:dns';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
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
  const body = Readable.from(chunks);
  const destroy = vi.spyOn(body, 'destroy');
  vi.mocked(undici.request).mockResolvedValueOnce({ statusCode, headers, body } as unknown as Awaited<ReturnType<typeof undici.request>>);
  return { destroy };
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

/** 요청 목적지만 로컬로 바꾸고 실제 undici 스트림의 비동기 error 이벤트까지 검사한다(#46). */
async function serveResponse(send: (response: ServerResponse) => void) {
  const { request } = await vi.importActual<typeof undici>('undici');
  const server = createServer((_request, response) => send(response));
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  onTestFinished(() => new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  }));
  const address = server.address() as AddressInfo;
  vi.mocked(undici.request).mockImplementationOnce(() => request(`http://127.0.0.1:${address.port}/`));
}

describe('fetchOriginalPage 응답', () => {
  it('리다이렉트마다 실제 요청을 한 번씩 측정하고 바이너리 요청에도 적용한다', async () => {
    respondOnce(302, { location: 'https://other.example/article' });
    respondOnce(200, {}, [Buffer.from('body')]);
    respondOnce(200, {}, [Buffer.from('bytes')]);
    const hosts: string[] = [];
    function observe<T>(url: URL, method: string, send: () => Promise<T>) {
      hosts.push(method + ' ' + url.hostname);
      return send();
    }
    await fetchOriginalPage('https://example.org/start', undefined, observe);
    await fetchOriginalBytes('https://cdn.example/content', undefined, observe);
    expect(hosts).toEqual(['GET example.org', 'GET other.example', 'GET cdn.example']);
    expect(undici.request).toHaveBeenCalledTimes(3);
  });

  it('실제 302 응답의 본문을 버리고 다음 페이지를 읽는다', async () => {
    await serveResponse((response) => response.writeHead(302, { location: '/article' }).end('Redirecting'));
    await serveResponse((response) => response.end('본문'));
    await expect(fetchOriginalPage('https://example.org/start')).resolves.toMatchObject({
      status: 200, finalUrl: 'https://example.org/article', html: '본문',
    });
  });

  it.each([403, 429, 503])('실제 %i 응답을 버려도 상태와 Retry-After를 유지한다', async (status) => {
    await serveResponse((response) => response.writeHead(status, { 'Retry-After': '60' }).end('Error'));
    await expect(fetchOriginalPage('https://example.org/error')).resolves.toMatchObject({
      status, retryAfter: '60', html: '',
    });
  });

  it('Content-Length가 5MB를 넘으면 나머지 본문을 기다리지 않고 거절한다', async () => {
    await serveResponse((response) => {
      response.writeHead(200, { 'Content-Length': '5242881' });
      response.write('start');
    });
    await expect(fetchOriginalPage('https://example.org/large')).rejects.toMatchObject({ reason: 'too-large' });
  });

  it('실제 chunked 응답을 읽다가 5MB를 넘으면 거절한다', async () => {
    await serveResponse((response) => {
      response.writeHead(200, { 'Transfer-Encoding': 'chunked' });
      response.end(Buffer.alloc(5 * 1024 * 1024 + 1));
    });
    await expect(fetchOriginalBytes('https://example.org/large.bin')).rejects.toMatchObject({ reason: 'too-large' });
  });

  it('정상 응답을 읽는 도중 연결이 끊기면 실패를 전달한다', async () => {
    await serveResponse((response) => {
      response.writeHead(200, { 'Content-Length': '100', connection: 'close' });
      response.end('incomplete');
    });
    await expect(fetchOriginalPage('https://example.org/broken')).rejects.toMatchObject({ reason: 'unreachable' });
  });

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

describe('원문 응답의 Content-Encoding', () => {
  const url = 'https://example.org/compressed';
  const html = '<html><body><p>과학 기사 본문</p></body></html>';

  it.each([
    ['GZip', gzipSync(html)], ['br', brotliCompressSync(html)], ['deflate', deflateSync(html)],
    ['gzip, br', brotliCompressSync(gzipSync(html))], ['identity', Buffer.from(html)],
  ] as const)('%s 응답을 문자셋 변환 전에 복원한다', async (encoding, bytes) => {
    await serveResponse((response) => response.writeHead(200, { 'Content-Encoding': encoding }).end(bytes));
    await expect(fetchOriginalPage(url)).resolves.toMatchObject({ html });
  });

  it('바이너리도 HTTP 압축만 해제한다', async () => {
    const bytes = Buffer.from([0, 255, 62, 1]);
    respondOnce(200, { 'content-encoding': 'gzip' }, [gzipSync(bytes)]);
    expect(await fetchOriginalBytes(url)).toEqual(new Uint8Array(bytes));
  });

  it('압축 해제 후에만 5MB를 넘는 응답도 거절한다', async () => {
    respondOnce(200, { 'content-encoding': 'gzip' }, [gzipSync(Buffer.alloc(5242881))]);
    await expect(fetchOriginalPage(url)).rejects.toMatchObject({ reason: 'too-large' });
  });

  it.each(['gzip', 'br', 'unknown', 'gzip, gzip, gzip, gzip'])('잘못된 %s 응답을 빈 본문이나 연결 장애와 구별한다', async (encoding) => {
    respondOnce(200, { 'content-encoding': encoding }, [Buffer.from('broken')]);
    await expect(fetchOriginalPage(url)).rejects.toMatchObject({ reason: 'encoding' });
  });

  it('오류 응답은 압축을 풀지 않고 원본 HTTP 상태를 보존한다', async () => {
    respondOnce(404, { 'content-encoding': 'gzip' });
    await expect(fetchOriginalPage(url)).resolves.toMatchObject({ status: 404, html: '' });
  });
});

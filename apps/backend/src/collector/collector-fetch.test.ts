/** 공통 HTTP 클라이언트의 요청 옵션과 재시도 정책을 Node fetch 경계에서 검사한다(ADR-0006). */
import { getGlobalDispatcher } from 'undici';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchCollectorResource } from './collector-fetch.ts';
import { httpClient } from './http-client.ts';

const url = 'https://example.org/feed';
const nativeFetch = vi.fn<typeof fetch>();
beforeEach(() => { vi.stubGlobal('fetch', nativeFetch.mockReset()); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('fetchCollectorResource', () => {
  it('공통 클라이언트가 지정한 취소 신호와 헤더, dispatcher를 유지하고 응답을 읽는다', async () => {
    nativeFetch.mockResolvedValue(new Response('<html>목록</html>'));
    const signal = new AbortController().signal;
    const dispatcher = getGlobalDispatcher();
    const result = await httpClient(url, { responseType: 'text', signal, dispatcher });
    expect(result).toBe('<html>목록</html>');
    const [address, options] = nativeFetch.mock.calls[0];
    expect(address).toBe(url);
    expect(options?.signal).toBe(signal);
    expect(options?.dispatcher).toBe(dispatcher);
    expect(new Headers(options?.headers).get('user-agent')).toBe('trendboda/1.0 (+personal feed reader)');
  });

  it.each([url, new URL(url), new Request(url, { method: 'POST' })])('요청과 옵션을 그대로 전달한다 (%s)', async (input) => {
    const response = new Response('native');
    nativeFetch.mockResolvedValue(response);
    const options = { headers: { 'user-agent': 'trendboda/1.0' } };
    expect(await fetchCollectorResource(input, options)).toBe(response);
    expect(nativeFetch).toHaveBeenCalledExactlyOnceWith(input, options);
  });

  it('503은 두 번 재시도한다', async () => {
    nativeFetch.mockImplementation(async () => new Response('unavailable', { status: 503 }));
    await expect(httpClient(url, { retryDelay: 0 })).rejects.toThrow('503');
    expect(nativeFetch).toHaveBeenCalledTimes(3);
  });

  it('403은 재시도하지 않는다', async () => {
    nativeFetch.mockResolvedValue(new Response('blocked', { status: 403 }));
    await expect(httpClient(url, { retryDelay: 0 })).rejects.toThrow('403');
    expect(nativeFetch).toHaveBeenCalledTimes(1);
  });

  it('네트워크 오류도 두 번 재시도한다', async () => {
    nativeFetch.mockRejectedValue(new TypeError('connection reset'));
    await expect(httpClient(url, { retryDelay: 0 })).rejects.toThrow('connection reset');
    expect(nativeFetch).toHaveBeenCalledTimes(3);
  });
});

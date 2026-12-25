/**
 * Entry의 원문 페이지를 가져온다(ADR-0011). 읽기 버튼과 본문 미리 수집에서 함께 쓴다(ADR-0023).
 *
 * 수집기의 ofetch 클라이언트(Node `fetch`)는 OpenAI처럼 Cloudflare가 지키는 사이트에서 403을 받는다.
 * undici `request`에 브라우저와 비슷한 헤더를 붙이면 통과한다(2026-09-29 확인). 그래서 따로 둔다.
 * 원문 주소는 누구나 올린 HN 링크일 수 있어서, 내부망 주소로는 연결하지 않는다.
 */
import { lookup as lookupDns } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import type { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { brotliDecompress, gunzip, inflate } from 'node:zlib';
import { Agent, request } from 'undici';
import type { ReaderFailureReason } from '@trendboda/api-types';
import { isWantedUrl, wantedProxyAgent } from './wanted-proxy.ts';

/** 원문 페이지 전체를 받기까지 기다리는 시간. Indie Hackers는 첫 바이트까지 6~7초 걸린다. */
const TIMEOUT_MILLISECONDS = 15_000;
/** 받을 HTML의 최대 크기. 넘으면 끊는다. */
const MAX_BODY_BYTES = 5 * 1024 * 1024;
/** 따라가는 리다이렉트 수. */
const MAX_REDIRECTS = 5;

const BROWSER_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'accept-language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
};

/** 가져온 원문 페이지. 상태 코드와 내용 종류는 판정하지 않고 그대로 돌려준다. */
export type OriginalPage = {
  status: number;
  retryAfter?: string;
  /** `content-type` 헤더. 없으면 빈 문자열. */
  contentType: string;
  html: string;
  /** 리다이렉트를 따라간 뒤의 주소. 본문의 상대 링크를 풀 때 기준이 된다. */
  finalUrl: string;
};

/** 리다이렉트의 다음 요청을 보내기 전에 자동 수집 정책을 적용한다. */
type BeforeRedirect = (destination: URL) => Promise<void>;

/** 원문 페이지를 가져오는 함수. 테스트에서는 가짜로 바꿔 넣는다. */
export type OriginalPageFetcher = (url: string, beforeRedirect?: BeforeRedirect) => Promise<OriginalPage>;

/** 원문 페이지가 참조하는 바이너리 본문(예: Higgsfield `.bin`)을 가져오는 함수. 테스트에서는 가짜로 바꿔 넣는다. */
export type OriginalBytesFetcher = (url: string, beforeRedirect?: BeforeRedirect) => Promise<Uint8Array>;

/** 원문 읽기가 실패한 이유를 담은 오류. 서버는 이 이유를 502 응답의 `reason`으로 돌려준다. */
export class ReaderFailure extends Error {
  readonly reason: ReaderFailureReason;
  readonly httpStatus?: number;
  readonly retryAfter?: string;

  constructor(reason: ReaderFailureReason, message: string, httpStatus?: number, retryAfter?: string) {
    super(message);
    this.reason = reason;
    this.httpStatus = httpStatus;
    this.retryAfter = retryAfter;
  }
}

/** 연결하지 않을 내부망·루프백·링크 로컬 주소. */
const privateAddresses = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  privateAddresses.addSubnet(network, prefix, 'ipv4');
}
privateAddresses.addAddress('::', 'ipv6'); // 운영체제에 따라 자기 자신으로 연결된다.
privateAddresses.addAddress('::1', 'ipv6');
privateAddresses.addSubnet('fc00::', 7, 'ipv6');
privateAddresses.addSubnet('fe80::', 10, 'ipv6');

const isPrivateAddress = (address: string, family: number) => privateAddresses.check(address, family === 6 ? 'ipv6' : 'ipv4');

/** DNS로 찾은 주소가 내부망이면 연결을 거부한다. 이름을 풀고 난 뒤에 검사해야 내부망을 가리키는 도메인도 막힌다. */
const lookupPublicAddress: LookupFunction = (hostname, options, callback) => {
  lookupDns(hostname, options, (error, address, family) => {
    if (error) return callback(error, address, family);
    const resolved = typeof address === 'string' ? [{ address, family: family ?? 4 }] : address;
    if (resolved.some((candidate) => isPrivateAddress(candidate.address, candidate.family))) {
      return callback(Object.assign(new Error(`내부망 주소입니다: ${hostname}`), { code: 'EPRIVATEADDRESS' }), address, family);
    }
    callback(null, address, family);
  });
};

const dispatcher = new Agent({ connect: { lookup: lookupPublicAddress } });

/** http·https이고 IP로 적힌 내부망 주소가 아닌지 확인한다. IP로 적힌 주소는 DNS를 거치지 않아 여기서 막는다. */
function assertFetchableUrl(url: URL) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ReaderFailure('unreachable', `http(s) 주소가 아닙니다: ${url.protocol}`);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(host);
  if (host === 'localhost' || (family !== 0 && isPrivateAddress(host, family))) throw new ReaderFailure('unreachable', `내부망 주소입니다: ${host}`);
}

/** `content-type`의 charset으로 본문을 글자로 바꾼다. 모르는 charset이면 UTF-8로 읽는다. */
function decodeBody(bytes: Buffer, contentType: string): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

type ResponseBody = AsyncIterable<Buffer> & Pick<Readable, 'once' | 'destroy'>;

/** 읽지 않을 본문만 중단한다. undici는 end 전에 destroy하면 비동기 error를 보낸다(#46). */
function discardBody(body: ResponseBody) {
  // 이 응답은 이미 폐기하기로 했으므로 늦게 오는 스트림 오류가 HTTP 판정을 바꾸지 않게 한다.
  body.once('error', () => undefined);
  body.destroy();
}

/** 응답 본문을 최대 크기까지만 읽는다. 넘으면 스트림을 끊고 `too-large`로 실패한다. */
async function readLimitedBody(body: ResponseBody, contentLength: number): Promise<Buffer> {
  if (contentLength > MAX_BODY_BYTES) {
    discardBody(body);
    throw new ReaderFailure('too-large', `원문이 너무 큽니다: ${contentLength}바이트`);
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of body) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      discardBody(body);
      throw new ReaderFailure('too-large', `원문이 ${MAX_BODY_BYTES}바이트를 넘습니다`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const decompressors = new Map([
  ['gzip', promisify(gunzip)], ['x-gzip', promisify(gunzip)],
  ['br', promisify(brotliDecompress)], ['deflate', promisify(inflate)],
]);

/** undici.request는 전송된 바이트를 그대로 준다. 문자셋 변환 전 각 압축 단계를 역순으로 풀고 중간 크기도 제한한다. */
async function decodeContent(bytes: Buffer, header: string | string[] | undefined): Promise<Buffer> {
  if (!header) return bytes;
  const encodings = String(header).toLowerCase().split(',').map((value) => value.trim());
  if (encodings.length > 3) throw new ReaderFailure('encoding', '원문의 압축 단계가 너무 많습니다');
  for (const encoding of encodings.reverse()) {
    if (encoding === 'identity') continue;
    const decompress = decompressors.get(encoding);
    if (!decompress) throw new ReaderFailure('encoding', '지원하지 않는 원문 압축 형식입니다');
    try {
      bytes = await decompress(bytes, { maxOutputLength: MAX_BODY_BYTES });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE') {
        throw new ReaderFailure('too-large', '압축을 푼 원문이 5MB를 넘습니다');
      }
      throw new ReaderFailure('encoding', '원문의 압축을 풀지 못했습니다');
    }
  }
  return bytes;
}

// 서버는 각 요청의 응답 시간만 측정한다. 로컬 CLI는 계측 없이 같은 요청을 보낸다.
type ObserveRequest = <T extends { statusCode: number }>(url: URL, method: 'GET', send: () => Promise<T>) => Promise<T>;

/** 리다이렉트와 내부망 차단을 거쳐 응답 상태·헤더·원본 바이트를 받는다.
 * @param observe 리다이렉트 각 단계에서 응답 헤더를 받기까지의 시간을 측정하는 함수(ADR-0025).
 */
async function fetchOriginalResponse(url: string, beforeRedirect?: BeforeRedirect, observe: ObserveRequest = (_, __, send) => send()): Promise<{ status: number; retryAfter?: string; contentType: string; bytes: Buffer; finalUrl: string }> {
  let remaining = TIMEOUT_MILLISECONDS;
  let currentUrl = new URL(url);
  for (let redirectCount = 0; ; redirectCount += 1) {
    // 정책상 보류나 DB 오류를 네트워크 장애로 바꾸지 않는다.
    if (redirectCount > 0) await beforeRedirect?.(currentUrl);
    // 호스트별 요청 간격을 기다린 시간은 전체 네트워크 제한에서 제외한다.
    if (remaining <= 0) throw new ReaderFailure('timeout', '원문 응답 시간 초과');
    const started = performance.now();
    const signal = AbortSignal.timeout(Math.ceil(remaining));
    try {
      assertFetchableUrl(currentUrl);
      const response = await observe(currentUrl, 'GET', () => request(currentUrl, {
        dispatcher: (isWantedUrl(currentUrl) && wantedProxyAgent) || dispatcher,
        headers: BROWSER_HEADERS,
        signal,
      }));
      const location = response.headers.location;
      if (response.statusCode >= 300 && response.statusCode < 400 && typeof location === 'string') {
        discardBody(response.body);
        if (redirectCount >= MAX_REDIRECTS) throw new ReaderFailure('unreachable', `리다이렉트가 ${MAX_REDIRECTS}번을 넘습니다`);
        remaining -= performance.now() - started;
        currentUrl = new URL(location, currentUrl);
        continue;
      }
      const contentType = String(response.headers['content-type'] ?? '');
      const retryAfter = response.headers['retry-after'];
      // 오류 페이지를 읽다 크기 제한이나 타임아웃으로 HTTP 상태와 Retry-After를 잃지 않는다.
      if (response.statusCode < 200 || response.statusCode >= 300) {
        discardBody(response.body);
        return { status: response.statusCode, contentType, bytes: Buffer.alloc(0), finalUrl: currentUrl.href,
          retryAfter: typeof retryAfter === 'string' ? retryAfter : undefined };
      }
      const transferred = await readLimitedBody(response.body, Number(response.headers['content-length'] ?? 0));
      const bytes = await decodeContent(transferred, response.headers['content-encoding']);
      return { status: response.statusCode, contentType, bytes, finalUrl: currentUrl.href,
        retryAfter: typeof retryAfter === 'string' ? retryAfter : undefined };
    } catch (error) {
      if (error instanceof ReaderFailure) throw error;
      if (signal.aborted) throw new ReaderFailure('timeout', `${TIMEOUT_MILLISECONDS / 1000}초 안에 원문을 받지 못했습니다`);
      throw new ReaderFailure('unreachable', `원문에 연결하지 못했습니다: ${String(error)}`);
    }
  }
}

/**
 * 원문 페이지를 가져온다. 리다이렉트는 직접 따라가며 매번 주소를 검사한다.
 *
 * @param observe 리다이렉트 각 단계에서 응답 헤더를 받기까지의 시간을 측정하는 함수(ADR-0025).
 * @throws {ReaderFailure} 타임아웃(`timeout`), 5MB 초과(`too-large`), 연결 실패·내부망 주소(`unreachable`)
 */
export async function fetchOriginalPage(url: string, beforeRedirect?: BeforeRedirect, observe?: ObserveRequest): Promise<OriginalPage> {
  const response = await fetchOriginalResponse(url, beforeRedirect, observe);
  return { status: response.status, retryAfter: response.retryAfter, contentType: response.contentType, html: decodeBody(response.bytes, response.contentType), finalUrl: response.finalUrl };
}

/**
 * 원문 페이지가 참조하는 바이너리 리소스를 가져온다. 2xx가 아니면 `upstream-status`로 실패한다.
 *
 * @param observe 리다이렉트 각 단계에서 응답 헤더를 받기까지의 시간을 측정하는 함수(ADR-0025).
 * @throws {ReaderFailure} 2xx가 아니거나(`upstream-status`) 타임아웃·용량 초과·연결 실패일 때
 */
export async function fetchOriginalBytes(url: string, beforeRedirect?: BeforeRedirect, observe?: ObserveRequest): Promise<Uint8Array> {
  const response = await fetchOriginalResponse(url, beforeRedirect, observe);
  if (response.status < 200 || response.status >= 300) throw new ReaderFailure('upstream-status', `원문이 ${response.status}로 응답했습니다`, response.status, response.retryAfter);
  return new Uint8Array(response.bytes);
}

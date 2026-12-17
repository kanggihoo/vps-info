/**
 * 외부 워커 ingest 엔드포인트의 Bearer 토큰 검증.
 * 두 토큰을 SHA-256으로 고정 길이(32바이트) 해싱한 뒤 `timingSafeEqual`로 비교해 길이·타이밍 노출을 막는다.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

/** 외부 워커 ingest 토큰 접두사. SOPS/Gitleaks 식별에도 사용한다. */
export const INGEST_TOKEN_PREFIX = 'tbi_';

/** 접두사(`tbi_`) 뒤에 최소 16자 이상의 랜덤 문자열이 있어야 유효한 설정으로 본다. */
export const INGEST_TOKEN_MIN_LENGTH = INGEST_TOKEN_PREFIX.length + 16;

/**
 * 서버에 설정된 ingest 토큰이 유효한 형식인지 확인한다(fail-closed).
 * 비어 있거나 너무 짧은 토큰으로는 ingest를 열지 않는다.
 */
export function isConfiguredIngestToken(token: string | undefined): token is string {
  return typeof token === 'string' && token.startsWith(INGEST_TOKEN_PREFIX) && token.length >= INGEST_TOKEN_MIN_LENGTH;
}

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function extractBearerToken(authorizationHeader: string | undefined): string | undefined {
  if (!authorizationHeader) return undefined;
  const match = /^bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  return match?.[1];
}

/**
 * `Authorization: Bearer <token>` 헤더를 검증한다.
 * @returns 설정된 토큰이 유효하고 요청 토큰과 일치하면 `true`.
 */
export function verifyIngestToken(authorizationHeader: string | undefined, expectedToken: string | undefined): boolean {
  if (!isConfiguredIngestToken(expectedToken)) return false;
  const providedToken = extractBearerToken(authorizationHeader);
  if (!isConfiguredIngestToken(providedToken)) return false;
  return timingSafeEqual(sha256Digest(providedToken), sha256Digest(expectedToken));
}

import { describe, expect, it } from 'vitest';
import { INGEST_TOKEN_MIN_LENGTH, isConfiguredIngestToken, verifyIngestToken } from './ingest-auth.ts';

const VALID_TOKEN = 'tbi_test_token_aaaaaaaaaaaaaaaa';

describe('isConfiguredIngestToken', () => {
  it('tbi_ 접두사와 최소 길이를 만족하면 true다', () => {
    expect(VALID_TOKEN.length).toBeGreaterThanOrEqual(INGEST_TOKEN_MIN_LENGTH);
    expect(isConfiguredIngestToken(VALID_TOKEN)).toBe(true);
  });

  it('비어 있거나 접두사가 다르거나 짧으면 false다', () => {
    expect(isConfiguredIngestToken(undefined)).toBe(false);
    expect(isConfiguredIngestToken('')).toBe(false);
    expect(isConfiguredIngestToken('wrong_prefix_aaaaaaaaaaaaaaaa')).toBe(false);
    expect(isConfiguredIngestToken('tbi_short')).toBe(false);
  });
});

describe('verifyIngestToken', () => {
  it('일치하는 Bearer 토큰을 통과시킨다 (대소문자 무관)', () => {
    expect(verifyIngestToken(`Bearer ${VALID_TOKEN}`, VALID_TOKEN)).toBe(true);
    expect(verifyIngestToken(`bearer ${VALID_TOKEN}`, VALID_TOKEN)).toBe(true);
    expect(verifyIngestToken(`  BEARER   ${VALID_TOKEN}  `, VALID_TOKEN)).toBe(true);
  });

  it('서버 토큰이 미설정이거나 형식이 잘못되면 항상 거부한다 (fail-closed)', () => {
    expect(verifyIngestToken(`Bearer ${VALID_TOKEN}`, undefined)).toBe(false);
    expect(verifyIngestToken(`Bearer ${VALID_TOKEN}`, '')).toBe(false);
    expect(verifyIngestToken(`Bearer ${VALID_TOKEN}`, 'tbi_short')).toBe(false);
    expect(verifyIngestToken('Bearer tbi_short', 'tbi_short')).toBe(false);
  });

  it('토큰이 다르거나 길이가 다르거나 헤더 형식이 잘못되면 거부한다', () => {
    expect(verifyIngestToken(undefined, VALID_TOKEN)).toBe(false);
    expect(verifyIngestToken(`Basic ${VALID_TOKEN}`, VALID_TOKEN)).toBe(false);
    expect(verifyIngestToken(VALID_TOKEN, VALID_TOKEN)).toBe(false);
    expect(verifyIngestToken('Bearer tbi_test_token_bbbbbbbbbbbbbbbb', VALID_TOKEN)).toBe(false);
    expect(verifyIngestToken(`Bearer ${VALID_TOKEN}_extra`, VALID_TOKEN)).toBe(false);
    expect(verifyIngestToken(`Bearer ${VALID_TOKEN} extra`, VALID_TOKEN)).toBe(false);
  });
});

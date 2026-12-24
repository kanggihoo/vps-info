/**
 * `collector`, `migrate` 등 비-Fastify 백엔드 프로세스가 쓰는 Pino 공통 로거.
 * 로그 형식은 docs/conventions/logging.md를 따른다.
 */
import pino from 'pino';
import { getTraceFields } from './tracing.ts';

/**
 * Pino 공통 설정.
 *
 * - `level`을 숫자(`30`) 대신 이름(`"info"`)으로 쓴다(Loki·Grafana 호환).
 * - Alloy가 컨테이너 라벨을 붙이므로 `pid`·`hostname` 기본 필드는 생략한다.
 * - `authorization`·`cookie` 헤더는 기록하지 않도록 마스킹한다.
 */
export const PINO_LOGGER_OPTIONS = {
  base: null,
  mixin: getTraceFields,
  formatters: {
    level: (label: string) => ({ level: label }),
  },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'headers.authorization', 'headers.cookie'],
    censor: '[REDACTED]',
  },
};

/**
 * `logging.md` 형식을 따르는 Pino 로거를 만든다.
 *
 * @param destination 테스트 등에서 출력 스트림을 바꿀 때 넘긴다.
 */
export function createLogger(destination?: pino.DestinationStream) {
  return destination ? pino(PINO_LOGGER_OPTIONS, destination) : pino(PINO_LOGGER_OPTIONS);
}

/** 백엔드 프로세스 공용 로거 인스턴스. */
export const logger = createLogger();

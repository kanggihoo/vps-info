/** Fastify의 첫 로그부터 응답 완료까지 nginx의 trace를 이어받는다(ADR-0025). */
import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Context } from '@opentelemetry/api';
import { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

/** Fastify는 onRequest보다 먼저 요청을 기록한다. 본문을 읽은 뒤에도 같은 요청의 context를 복원한다. */
export class RequestTracing extends LogController {
  private readonly requests = new WeakMap<FastifyRequest, { active: Context; abort: () => void }>();

  override incomingRequest(request: FastifyRequest, reply: FastifyReply) {
    const route = request.routeOptions.url;
    if (!route?.startsWith('/api/')) return super.incomingRequest(request, reply);
    if (route === '/api/health' || /uptimerobot|blackbox/i.test(request.headers['user-agent'] ?? '')) return;
    const parent = propagation.extract(ROOT_CONTEXT, request.headers);
    const span = trace.getTracer('vps-info').startSpan(`${request.method} ${route}`, {
      kind: SpanKind.SERVER, attributes: { 'http.request.method': request.method, 'http.route': route },
    }, parent);
    const active = trace.setSpan(parent, span);
    const abort = () => {
      // 정상 응답도 close가 발생한다. 비동기 onResponse가 끝나기 전일 수 있다.
      if (reply.raw.writableFinished) return;
      this.requests.delete(request);
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
    };
    this.requests.set(request, { active, abort });
    reply.raw.once('close', abort);
    context.with(active, () => request.log.info({ method: request.method, route }, 'incoming request'));
  }

  override requestCompleted(error: Error | null | undefined, request: FastifyRequest, reply: FastifyReply) {
    const route = request.routeOptions.url;
    if (!route?.startsWith('/api/')) return super.requestCompleted(error, request, reply);
    const state = this.requests.get(request);
    if (!state && !error && reply.statusCode < 400) return;
    if (state) {
      this.requests.delete(request);
      reply.raw.removeListener('close', state.abort);
    }
    context.with(state?.active ?? ROOT_CONTEXT, () => {
      const span = trace.getActiveSpan();
      const fields = {
        event: 'api.request', method: request.method, route,
        statusCode: reply.statusCode, durationMs: reply.elapsedTime,
      };
      try {
        span?.setAttribute('http.response.status_code', reply.statusCode);
        if (error || reply.statusCode >= 500) span?.setStatus({ code: SpanStatusCode.ERROR });
        if (error) reply.log.error({ ...fields, err: error }, 'request errored');
        else if (reply.statusCode >= 500 || !state) reply.log.error(fields, 'request completed');
        else reply.log.info(fields, 'request completed');
      } finally {
        span?.end();
      }
    });
  }

  /** 요청 본문이 다른 비동기 작업에서 도착해도 handler가 올바른 span 아래에서 실행되게 한다. */
  register(server: FastifyInstance) {
    const resume = (request: FastifyRequest, _reply: FastifyReply, done: () => void) =>
      context.with(this.requests.get(request)?.active ?? ROOT_CONTEXT, done);
    server.addHook('onRequest', resume);
    server.addHook('preValidation', resume);
    // logger: false여도 Fastify가 응답 리스너를 설치해 requestCompleted를 호출하게 한다.
    server.addHook('onResponse', resume);
  }
}

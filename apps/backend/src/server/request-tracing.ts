/** Fastify의 첫 로그부터 응답 완료까지 nginx의 trace를 이어받는다(ADR-0025). */
import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Context } from '@opentelemetry/api';
import { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

/** Fastify는 onRequest보다 먼저 요청을 기록한다. 본문을 읽은 뒤에도 같은 요청의 context를 복원한다. */
export class RequestTracing extends LogController {
  private readonly requests = new WeakMap<FastifyRequest, Context>();

  override incomingRequest(request: FastifyRequest, reply: FastifyReply) {
    const route = request.routeOptions.url;
    if (route === '/api/health') return;
    if (!route?.startsWith('/api/') || /uptimerobot|blackbox/i.test(request.headers['user-agent'] ?? '')) {
      return super.incomingRequest(request, reply);
    }
    const parent = propagation.extract(ROOT_CONTEXT, request.headers);
    const span = trace.getTracer('vps-info').startSpan(`${request.method} ${route}`, {
      kind: SpanKind.SERVER, attributes: { 'http.request.method': request.method, 'http.route': route },
    }, parent);
    const active = trace.setSpan(parent, span);
    this.requests.set(request, active);
    context.with(active, () => request.log.info({ method: request.method, route }, 'incoming request'));
    const abort = () => {
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
    };
    reply.raw.once('close', abort);
    reply.raw.once('finish', () => {
      reply.raw.removeListener('close', abort);
      span.setAttribute('http.response.status_code', reply.statusCode);
      if (reply.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
    });
  }

  override requestCompleted(error: Error | null | undefined, request: FastifyRequest, reply: FastifyReply) {
    if (request.routeOptions.url === '/api/health' && !error && reply.statusCode < 400) return;
    const active = this.requests.get(request);
    if (!active) return super.requestCompleted(error, request, reply);
    context.with(active, () => {
      const fields = {
        event: 'api.request', method: request.method, route: request.routeOptions.url,
        statusCode: reply.statusCode, durationMs: reply.elapsedTime,
      };
      if (error) reply.log.error({ ...fields, err: error }, 'request errored');
      else reply.log.info(fields, 'request completed');
    });
  }

  /** 요청 본문이 다른 비동기 작업에서 도착해도 handler가 올바른 span 아래에서 실행되게 한다. */
  register(server: FastifyInstance) {
    const resume = (request: FastifyRequest, _reply: FastifyReply, done: () => void) =>
      context.with(this.requests.get(request) ?? ROOT_CONTEXT, done);
    server.addHook('onRequest', resume);
    server.addHook('preValidation', resume);
  }
}

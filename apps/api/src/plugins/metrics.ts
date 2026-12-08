import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import { collectDefaultMetrics, Registry, Histogram, Counter, Gauge } from 'prom-client';
import { config } from '../shared/config.js';

declare module 'fastify' {
  interface FastifyInstance {
    metrics: {
      registry: Registry;
      requestDuration: Histogram;
      requestTotal: Counter;
      activeConnections: Gauge;
    };
  }
}

const metricsPlugin: FastifyPluginAsync = async (fastify) => {
  if (!config.PROMETHEUS_ENABLED) return;

  const registry = new Registry();
  collectDefaultMetrics({ register: registry });

  const requestDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duration of HTTP requests in seconds',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  const requestTotal = new Counter({
    name: 'http_requests_total',
    help: 'Total number of HTTP requests',
    labelNames: ['method', 'route', 'status_code'],
    registers: [registry],
  });

  const activeConnections = new Gauge({
    name: 'active_connections',
    help: 'Number of active connections',
    registers: [registry],
  });

  fastify.decorate('metrics', { registry, requestDuration, requestTotal, activeConnections });

  fastify.addHook('onRequest', async () => {
    activeConnections.inc();
  });

  fastify.addHook('onResponse', async (request, reply) => {
    activeConnections.dec();
    // Use the route pattern (not the actual URL) to prevent cardinality explosion
    // from paths like /disputes/:id where :id is a unique UUID per request.
    const route = request.routeOptions?.url ?? 'unknown';
    const labels = {
      method: request.method,
      route,
      status_code: String(reply.statusCode),
    };
    requestTotal.inc(labels);
    // Duration is tracked via reply.elapsedTime (ms) — convert to seconds
    requestDuration.observe(labels, reply.elapsedTime / 1000);
  });

  fastify.get('/metrics', { logLevel: 'silent' }, async (request, reply) => {
    const metricsToken = config.METRICS_TOKEN;
    if (metricsToken) {
      const auth = request.headers['authorization'] ?? '';
      if (auth !== `Bearer ${metricsToken}`) {
        return reply.code(401).send({ error: 'Unauthorized' });
      }
    }
    const metrics = await registry.metrics();
    await reply.type('text/plain; version=0.0.4').send(metrics);
  });
};

export default fp(metricsPlugin, { name: 'metrics' });

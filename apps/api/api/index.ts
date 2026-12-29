import type { IncomingMessage, ServerResponse } from 'http';
import { createApp } from '../src/bootstrap';

type Server = { emit(event: 'request', req: IncomingMessage, res: ServerResponse): void };

// Cache the initialised app across warm invocations.
let server: Promise<Server> | undefined;

async function init(): Promise<Server> {
  const app = await createApp();
  await app.init();
  const fastify = app.getHttpAdapter().getInstance();
  await fastify.ready();
  return fastify.server as Server;
}

export default async function (req: IncomingMessage, res: ServerResponse) {
  // A failed start must not be cached, or this instance would fail every request after it.
  server ??= init().catch((e) => {
    server = undefined;
    throw e;
  });
  (await server).emit('request', req, res);
}

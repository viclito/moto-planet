import { serve } from '@hono/node-server';
import { app } from './app.js';
import { config } from './config.js';
import { closePool } from './db.js';

const server = serve(
  {
    fetch: app.fetch,
    port: config.port,
  },
  (info) => {
    console.log(`Moto Planet Node API listening on http://localhost:${info.port}`);
  }
);

function shutdown() {
  server.close(() => {
    void closePool().finally(() => process.exit(0));
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

import type { IncomingMessage, ServerResponse } from 'http';
import { app } from '../server/app.ts';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}

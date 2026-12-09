import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  app,
  buildSnapshot,
  ensureDbInitialized,
  runAiCycle,
  setOnBroadcastSnapshot,
} from './server/app.ts';
import { verifyMt5BridgeToken, verifySessionToken } from './server/auth.ts';

const server = http.createServer(app);
const clientWss = new WebSocketServer({ noServer: true });
const mt5Wss = new WebSocketServer({ noServer: true });

setOnBroadcastSnapshot(async () => {
  if (clientWss.clients.size === 0) return;
  const snap = await buildSnapshot();
  const payload = JSON.stringify({ type: 'snapshot', data: snap });
  for (const client of clientWss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
});

server.on('upgrade', async (request, socket, head) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  if (url.pathname === '/ws/client') {
    const token = url.searchParams.get('token');
    if (!verifySessionToken(token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    clientWss.handleUpgrade(request, socket, head, (ws) => {
      clientWss.emit('connection', ws, request);
    });
  } else if (url.pathname === '/ws/mt5') {
    const authHeader = request.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : url.searchParams.get('token');
    if (!(await verifyMt5BridgeToken(bearer))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    mt5Wss.handleUpgrade(request, socket, head, (ws) => {
      mt5Wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

clientWss.on('connection', async (ws) => {
  try {
    ws.send(JSON.stringify({ type: 'snapshot', data: await buildSnapshot() }));
  } catch (err) {
    console.error('Erro ao enviar snapshot inicial via WS:', err);
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);

  await ensureDbInitialized();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(process.cwd(), 'dist/index.html'));
    });
  }

  let aiCycleRunning = false;
  setInterval(async () => {
    if (aiCycleRunning) return;
    aiCycleRunning = true;
    try {
      await runAiCycle();
    } catch (err) {
      console.error('Erro no ciclo da IA:', err);
    } finally {
      aiCycleRunning = false;
    }
  }, 2000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Trading MT5 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Falha ao iniciar servidor:', err);
  process.exit(1);
});

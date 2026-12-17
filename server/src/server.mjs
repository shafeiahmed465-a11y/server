import { pathToFileURL } from 'node:url';
import { AuthAndStatsStore } from './auth.mjs';
import { createRealtimeServer } from './wsServer.mjs';
import { RoomManager } from './roomManager.mjs';

export function startMultiplayerServer(options = {}) {
  const nodeEnv = options.nodeEnv ?? (process.env.NODE_ENV || 'development');
  const isProd = nodeEnv === 'production';
  const port = options.port ?? Number(process.env.PORT ?? 8787);
  const host = options.host ?? (process.env.HOST || '0.0.0.0');
  const dataDir = options.dataDir !== undefined ? options.dataDir : (process.env.DATA_DIR || './data');
  const sessionSecret = options.sessionSecret ?? (process.env.SESSION_SECRET || '');
  if (isProd && sessionSecret.trim().length < 32) {
    return Promise.reject(
      new Error('SESSION_SECRET must be set to at least 32 characters when NODE_ENV=production')
    );
  }
  const rawAllowedOrigins = options.allowedOrigins ?? process.env.ALLOWED_ORIGINS ?? (isProd ? '' : '*');
  const allowedOrigins = rawAllowedOrigins
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const matchTickMs = options.matchTickMs ?? Number(process.env.MATCH_TICK_MS || 100);
  const economyTickMs = options.economyTickMs ?? Number(process.env.ECONOMY_TICK_MS || 2000);
  const disconnectGraceMs = options.disconnectGraceMs ?? Number(process.env.DISCONNECT_GRACE_MS || 45000);
  const roomExpiryMs = options.roomExpiryMs ?? Number(process.env.ROOM_EXPIRY_MS || 600000);

  const authStore = new AuthAndStatsStore({ dataDir, sessionSecret });
  const roomManager = new RoomManager(authStore, {
    matchTickMs,
    economyTickMs,
    disconnectGraceMs,
    roomExpiryMs
  });

  const realtime = createRealtimeServer({
    allowedOrigins,
    httpHandler: (req, res, connections) => {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname === '/health' || url.pathname === '/healthz') {
        const body = {
          status: 'ok',
          service: 'kingdoms-of-the-desert-mp',
          version: '0.10.0',
          connections: connections.size,
          ...roomManager.getActiveSummary()
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
        return;
      }
      if (url.pathname === '/stats') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          connections: connections.size,
          profilesRegistered: authStore.profiles.size,
          matchesRecorded: authStore.matches.length,
          ...roomManager.getActiveSummary()
        }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    },
    onConnection: (conn) => {
      conn.onMessage = (text) => roomManager.handleMessage(conn, text);
      conn._userCloseHandler = () => roomManager.handleDisconnect(conn);
    }
  });

  return new Promise((resolve, reject) => {
    realtime.server.on('error', reject);
    realtime.server.listen(port, host, () => {
      const address = realtime.server.address();
      const boundPort = typeof address === 'object' && address ? address.port : port;
      resolve({
        port: boundPort,
        host,
        authStore,
        roomManager,
        stop: async () => {
          roomManager.shutdown();
          await realtime.shutdown();
        }
      });
    });
  });
}

// Run standalone when executed directly (`node src/server.mjs`)
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  startMultiplayerServer().then((srv) => {
    console.log(
      `[KingdomsMP] Authoritative server listening on ws://${srv.host}:${srv.port} (health: http://${srv.host}:${srv.port}/health)`
    );
    const onSignal = async () => {
      await srv.stop();
      process.exit(0);
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
  }).catch((err) => {
    console.error('[KingdomsMP] Failed to start:', err);
    process.exit(1);
  });
}

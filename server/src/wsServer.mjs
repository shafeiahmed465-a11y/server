import http from 'node:http';
import crypto from 'node:crypto';

const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD_BYTES = 262144; // 256 KB guard

export class WebSocketConnection {
  constructor(socket, req, onClose) {
    this.id = crypto.randomUUID();
    this.socket = socket;
    this.req = req;
    this.remoteAddress = req.socket?.remoteAddress || 'unknown';
    this.closed = false;
    this.isAlive = true;
    this.buffer = Buffer.alloc(0);
    this.fragmentOpcode = null;
    this.fragmentChunks = [];
    this.onMessage = null;
    this.onCloseCallback = onClose;
    this.playerId = null;
    this.rateTokens = 40;
    this.lastRateRefillMs = Date.now();

    socket.setNoDelay(true);

    socket.on('data', (chunk) => this._handleData(chunk));
    socket.on('error', () => this.close(1011, 'Socket error'));
    socket.on('close', () => this._emitClose(1006, 'Socket closed'));
  }

  consumeRateLimit(cost = 1) {
    const now = Date.now();
    const elapsedSec = (now - this.lastRateRefillMs) / 1000;
    if (elapsedSec > 0) {
      this.rateTokens = Math.min(50, this.rateTokens + elapsedSec * 25);
      this.lastRateRefillMs = now;
    }
    if (this.rateTokens < cost) {
      return false;
    }
    this.rateTokens -= cost;
    return true;
  }

  sendJson(obj) {
    if (this.closed || this.socket.destroyed) return false;
    const text = JSON.stringify(obj);
    return this.sendText(text);
  }

  sendText(text) {
    if (this.closed || this.socket.destroyed) return false;
    const payload = Buffer.from(text, 'utf8');
    return this._sendFrame(0x1, payload);
  }

  ping(data = Buffer.alloc(0)) {
    if (this.closed || this.socket.destroyed) return false;
    return this._sendFrame(0x9, data);
  }

  pong(data = Buffer.alloc(0)) {
    if (this.closed || this.socket.destroyed) return false;
    return this._sendFrame(0xA, data);
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    this.closed = true;
    try {
      const reasonBuf = Buffer.from(reason.slice(0, 120), 'utf8');
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      this._sendFrame(0x8, payload);
    } catch {
      // ignore write errors during close
    }
    try {
      this.socket.end();
    } catch {
      // ignore
    }
    this._emitClose(code, reason);
  }

  _emitClose(code, reason) {
    if (!this.closed) this.closed = true;
    if (this.onCloseCallback) {
      const cb = this.onCloseCallback;
      this.onCloseCallback = null;
      cb(code, reason);
    }
  }

  _sendFrame(opcode, payload) {
    if (this.socket.destroyed || !this.socket.writable) return false;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payload]));
      return true;
    } catch {
      return false;
    }
  }

  _handleData(chunk) {
    if (this.closed) return;
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > MAX_PAYLOAD_BYTES * 2) {
      this.close(1009, 'Buffer overflow');
      return;
    }

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
          this.close(1009, 'Message too large');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_PAYLOAD_BYTES) {
        this.close(1009, 'Payload too large');
        return;
      }

      if (!masked) {
        // RFC 6455 requires all client-to-server frames to be masked
        this.close(1002, 'Unmasked client frame');
        return;
      }

      const frameTotalLen = offset + 4 + payloadLen;
      if (this.buffer.length < frameTotalLen) return;

      const maskKey = this.buffer.subarray(offset, offset + 4);
      const maskedPayload = this.buffer.subarray(offset + 4, frameTotalLen);
      const payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = maskedPayload[i] ^ maskKey[i & 3];
      }

      this.buffer = this.buffer.subarray(frameTotalLen);
      this.isAlive = true;

      if (opcode === 0x8) {
        this.close(1000, 'Client closed');
        return;
      }
      if (opcode === 0x9) {
        this.pong(payload);
        continue;
      }
      if (opcode === 0xA) {
        continue;
      }

      if (opcode === 0x0) {
        if (this.fragmentOpcode === null) {
          this.close(1002, 'Unexpected continuation frame');
          return;
        }
        this.fragmentChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragmentChunks);
          const op = this.fragmentOpcode;
          this.fragmentOpcode = null;
          this.fragmentChunks = [];
          if (op === 0x1 && this.onMessage) {
            this.onMessage(full.toString('utf8'));
          }
        }
      } else if (opcode === 0x1 || opcode === 0x2) {
        if (!fin) {
          this.fragmentOpcode = opcode;
          this.fragmentChunks = [payload];
        } else if (opcode === 0x1 && this.onMessage) {
          this.onMessage(payload.toString('utf8'));
        }
      } else {
        this.close(1003, 'Unsupported opcode');
        return;
      }
    }
  }
}

export function createRealtimeServer({
  allowedOrigins = ['*'],
  httpHandler,
  onConnection
}) {
  const connections = new Set();

  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (httpHandler) {
      httpHandler(req, res, connections);
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  server.on('upgrade', (req, socket) => {
    const upgrade = (req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    const origin = req.headers.origin;

    if (upgrade !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    if (
      origin &&
      !allowedOrigins.includes('*') &&
      !allowedOrigins.includes(origin)
    ) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(`${key}${WS_MAGIC}`)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n'
    ];
    socket.write(headers.join('\r\n'));

    const conn = new WebSocketConnection(socket, req, (code, reason) => {
      connections.delete(conn);
      if (conn._userCloseHandler) {
        conn._userCloseHandler(code, reason);
      }
    });
    connections.add(conn);
    onConnection(conn, req);
  });

  const heartbeatInterval = setInterval(() => {
    for (const conn of connections) {
      if (!conn.isAlive) {
        conn.close(1001, 'Heartbeat timeout');
        continue;
      }
      conn.isAlive = false;
      conn.ping();
    }
  }, 15000);
  heartbeatInterval.unref?.();

  return {
    server,
    connections,
    shutdown: () => {
      clearInterval(heartbeatInterval);
      for (const conn of connections) {
        conn.close(1001, 'Server shutting down');
      }
      connections.clear();
      return new Promise((resolve) => {
        server.close(() => resolve());
      });
    }
  };
}

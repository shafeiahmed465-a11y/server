import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import crypto from 'node:crypto';
import { startMultiplayerServer } from '../src/server.mjs';
import { MatchSimulation } from '../src/matchSimulation.mjs';

// Minimal RFC 6455 test client over raw net.Socket so tests require zero external packages
class TestWsClient {
  constructor(port, options = {}) {
    this.port = port;
    this.origin = options.origin || null;
    this.socket = null;
    this.queue = [];
    this.waiters = [];
    this.rawBuffer = Buffer.alloc(0);
    this.upgraded = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const sock = net.createConnection({ host: '127.0.0.1', port: this.port }, () => {
        const originHeader = this.origin ? `Origin: ${this.origin}\r\n` : '';
        sock.write(
          `GET / HTTP/1.1\r\nHost: 127.0.0.1:${this.port}\r\n${originHeader}Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      this.socket = sock;

      sock.on('error', reject);
      sock.on('data', (chunk) => {
        this.rawBuffer = Buffer.concat([this.rawBuffer, chunk]);
        if (!this.upgraded) {
          const idx = this.rawBuffer.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const headerText = this.rawBuffer.subarray(0, idx).toString('utf8');
          this.rawBuffer = this.rawBuffer.subarray(idx + 4);
          if (!headerText.includes('101 Switching Protocols')) {
            reject(new Error(`Handshake failed: ${headerText}`));
            return;
          }
          this.upgraded = true;
          resolve();
        }
        this._drainFrames();
      });
    });
  }

  _drainFrames() {
    while (this.rawBuffer.length >= 2) {
      const b0 = this.rawBuffer[0];
      const b1 = this.rawBuffer[1];
      const opcode = b0 & 0x0f;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.rawBuffer.length < 4) return;
        len = this.rawBuffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.rawBuffer.length < 10) return;
        len = Number(this.rawBuffer.readBigUInt64BE(2));
        offset = 10;
      }
      if (this.rawBuffer.length < offset + len) return;
      const payload = this.rawBuffer.subarray(offset, offset + len);
      this.rawBuffer = this.rawBuffer.subarray(offset + len);

      if (opcode === 0x9) {
        this._sendRawFrame(0xA, payload);
        continue;
      }
      if (opcode === 0x8) {
        this.socket.end();
        continue;
      }
      if (opcode === 0x1) {
        const msg = JSON.parse(payload.toString('utf8'));
        const idx = this.waiters.findIndex((w) => w.predicate(msg));
        if (idx !== -1) {
          const [w] = this.waiters.splice(idx, 1);
          clearTimeout(w.timer);
          w.resolve(msg);
        } else {
          this.queue.push(msg);
        }
      }
    }
  }

  _sendRawFrame(opcode, payload) {
    const mask = crypto.randomBytes(4);
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    const masked = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) {
      masked[i] = payload[i] ^ mask[i & 3];
    }
    this.socket.write(Buffer.concat([header, mask, masked]));
  }

  send(obj) {
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    this._sendRawFrame(0x1, payload);
  }

  waitFor(predicate, timeoutMs = 4000) {
    const qIdx = this.queue.findIndex(predicate);
    if (qIdx !== -1) {
      return Promise.resolve(this.queue.splice(qIdx, 1)[0]);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.timer === timer);
        if (idx !== -1) this.waiters.splice(idx, 1);
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for message`));
      }, timeoutMs);
      this.waiters.push({ predicate, resolve, reject, timer });
    });
  }

  close() {
    try {
      this.socket?.destroy();
    } catch {
      // ignore
    }
  }
}

test('Authoritative 1v1 Multiplayer Lifecycle: Auth, Private Rooms, Validation, Live Sync, Reconnect & Rematch', async (t) => {
  const srv = await startMultiplayerServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: '',
    sessionSecret: 'test-secret-for-hmac-signing-verification-12345',
    matchTickMs: 50,
    economyTickMs: 400,
    disconnectGraceMs: 450
  });
  t.after(async () => srv.stop());

  // 1. Health endpoint
  const healthRes = await fetch(`http://127.0.0.1:${srv.port}/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.status, 'ok');
  assert.equal(healthJson.version, '0.10.0');

  // 2. Connect Player 1 & Player 2
  const c1 = new TestWsClient(srv.port);
  const c2 = new TestWsClient(srv.port);
  const c3 = new TestWsClient(srv.port);
  await Promise.all([c1.connect(), c2.connect(), c3.connect()]);
  t.after(() => {
    c1.close();
    c2.close();
    c3.close();
  });

  c1.send({ type: 'AUTH', displayName: 'Salahuddin', preferredColorHex: '#D4AF37' });
  const auth1 = await c1.waitFor((m) => m.type === 'AUTH_OK');
  assert.ok(auth1.token.startsWith('v1.'));
  assert.equal(auth1.profile.displayName, 'Salahuddin');

  c2.send({ type: 'AUTH', displayName: 'Baldwin', preferredColorHex: '#1E88E5' });
  const auth2 = await c2.waitFor((m) => m.type === 'AUTH_OK');

  c3.send({ type: 'AUTH', displayName: 'Spectator', preferredColorHex: '#C62828' });
  await c3.waitFor((m) => m.type === 'AUTH_OK');

  // 3. Create Private Room & test Join / Full rejections
  c1.send({ type: 'CREATE_ROOM', isPrivate: true, mapPreset: 'OASIS_CROSSROADS', matchDurationSec: 600 });
  const created = await c1.waitFor((m) => m.type === 'ROOM_CREATED');
  const roomCode = created.room.roomCode;
  assert.equal(roomCode.length, 6);

  // Invalid code fails
  c2.send({ type: 'JOIN_ROOM', roomCode: 'XXXXXX' });
  const notFoundErr = await c2.waitFor((m) => m.type === 'ERROR');
  assert.equal(notFoundErr.code, 'ROOM_NOT_FOUND');

  // Valid code succeeds
  c2.send({ type: 'JOIN_ROOM', roomCode });
  const joined = await c2.waitFor((m) => m.type === 'ROOM_JOINED');
  assert.equal(joined.room.players.length, 2);

  // 3rd player is rejected with ROOM_FULL
  c3.send({ type: 'JOIN_ROOM', roomCode });
  const fullErr = await c3.waitFor((m) => m.type === 'ERROR');
  assert.equal(fullErr.code, 'ROOM_FULL');

  // 4. Readiness gating
  c1.send({ type: 'START_MATCH' });
  const notReadyErr = await c1.waitFor((m) => m.type === 'ERROR');
  assert.equal(notReadyErr.code, 'PLAYERS_NOT_READY');

  c1.send({ type: 'SET_READY', ready: true });
  c2.send({ type: 'SET_READY', ready: true });
  await c1.waitFor((m) => m.type === 'ROOM_STATE' && m.room.players.every((p) => p.ready));

  // Host starts match -> both receive MATCH_STARTED + authoritative MATCH_SNAPSHOT
  c1.send({ type: 'START_MATCH' });
  const mStart1 = await c1.waitFor((m) => m.type === 'MATCH_STARTED');
  const mStart2 = await c2.waitFor((m) => m.type === 'MATCH_STARTED');
  assert.equal(mStart1.yourSlot, 1);
  assert.equal(mStart2.yourSlot, 2);

  const snap1 = await c1.waitFor((m) => m.type === 'MATCH_SNAPSHOT');
  const snap2 = await c2.waitFor((m) => m.type === 'MATCH_SNAPSHOT');
  assert.equal(snap1.matchId, snap2.matchId);
  assert.equal(snap1.buildings.length, snap2.buildings.length);

  // 5. Server command validation & authoritative placement
  // Illegal build inside enemy perimeter
  c1.send({ type: 'PLACE_BUILDING', cmdId: 'bad-1', buildingType: 'FARM', gridX: 18, gridY: 3 });
  const badRes = await c1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'bad-1');
  assert.equal(badRes.code, 'ENEMY_TERRITORY');

  // Valid simultaneous building placement by Player 1 & Player 2
  c1.send({ type: 'PLACE_BUILDING', cmdId: 'p1-house', buildingType: 'HOUSE', gridX: 2, gridY: 18 });
  const ack1 = await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'p1-house');
  assert.equal(ack1.commandType, 'PLACE_BUILDING');

  // Duplicate cmdId is rejected cleanly
  c1.send({ type: 'PLACE_BUILDING', cmdId: 'p1-house', buildingType: 'HOUSE', gridX: 2, gridY: 19 });
  const dupRes = await c1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'p1-house');
  assert.equal(dupRes.code, 'DUPLICATE_COMMAND');

  c2.send({ type: 'PLACE_BUILDING', cmdId: 'p2-house', buildingType: 'HOUSE', gridX: 20, gridY: 3 });
  await c2.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'p2-house');

  // Unauthorized unit command (P1 tries to command P2's unit)
  c1.send({ type: 'MOVE_UNITS', cmdId: 'steal-u', unitIds: ['u_s2_1'], targetX: 12, targetY: 12 });
  const stealRej = await c1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'steal-u');
  assert.equal(stealRej.code, 'NO_VALID_UNITS');

  // Real recruitment + movement
  c1.send({ type: 'RECRUIT_UNIT', cmdId: 'rec-1', buildingId: 'barracks_s1', unitType: 'SWORDSMAN' });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'rec-1');

  c1.send({ type: 'MOVE_UNITS', cmdId: 'mv-1', unitIds: ['u_s1_1', 'u_s1_2'], targetX: 11, targetY: 11, formation: 'SHIELD_WALL' });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'mv-1');

  // Wait for delta/snapshot reflecting new houses and unit movement
  const movedSnap = await c2.waitFor(
    (m) =>
      m.type === 'MATCH_SNAPSHOT' &&
      m.buildings.some((b) => b.gridX === 2 && b.gridY === 18 && b.ownerSlot === 1) &&
      m.buildings.some((b) => b.gridX === 20 && b.gridY === 3 && b.ownerSlot === 2) &&
      m.units.some((u) => u.id === 'u_s1_1' && u.gridX > 6.5)
  );
  assert.ok(movedSnap.serverTick > 1);

  // 6. Disconnect & Reconnect recovery within grace period
  c2.close();
  const oppDisc = await c1.waitFor((m) => m.type === 'OPPONENT_DISCONNECTED');
  assert.equal(oppDisc.slot, 2);

  const c2Reconnected = new TestWsClient(srv.port);
  await c2Reconnected.connect();
  t.after(() => c2Reconnected.close());
  c2Reconnected.send({
    type: 'AUTH',
    playerId: auth2.profile.playerId,
    token: auth2.token,
    displayName: 'Baldwin',
    preferredColorHex: '#1E88E5'
  });
  const reAuth = await c2Reconnected.waitFor((m) => m.type === 'AUTH_OK');
  assert.equal(reAuth.activeRoomCode, roomCode);

  c2Reconnected.send({ type: 'RECONNECT_MATCH', roomCode });
  const recOk = await c2Reconnected.waitFor((m) => m.type === 'RECONNECT_OK');
  assert.equal(recOk.yourSlot, 2);
  await c2Reconnected.waitFor((m) => m.type === 'MATCH_SNAPSHOT');
  await c1.waitFor((m) => m.type === 'OPPONENT_RECONNECTED');

  // 7. Surrender & Rematch flow
  c2Reconnected.send({ type: 'SURRENDER', cmdId: 'sur-1' });
  const endSnap1 = await c1.waitFor((m) => m.type === 'MATCH_SNAPSHOT' && m.status === 'FINISHED');
  assert.equal(endSnap1.winnerSlot, 1);
  assert.equal(endSnap1.endReason, 'SURRENDER');

  const prof1After = await c1.waitFor((m) => m.type === 'PROFILE_UPDATED');
  assert.equal(prof1After.profile.wins, 1);

  // Both accept rematch -> starts new match automatically
  c1.send({ type: 'REMATCH_VOTE', accept: true });
  c2Reconnected.send({ type: 'REMATCH_VOTE', accept: true });
  const rematchStarted = await c1.waitFor((m) => m.type === 'MATCH_STARTED');
  assert.notEqual(rematchStarted.matchId, snap1.matchId);

  // 8. Disconnect timeout forfeit test on second match
  c2Reconnected.close();
  await c1.waitFor((m) => m.type === 'OPPONENT_DISCONNECTED');
  const forfeitSnap = await c1.waitFor(
    (m) => m.type === 'MATCH_SNAPSHOT' && m.status === 'FINISHED' && m.endReason === 'DISCONNECT_TIMEOUT',
    3000
  );
  assert.equal(forfeitSnap.winnerSlot, 1);
});

test('Quick Match, Cancel Queue, Building Lifecycle, Security Hardening, Combat Siege & Concurrent Match Isolation', async (t) => {
  const srv = await startMultiplayerServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: '',
    sessionSecret: 'test-secret-for-security-and-combat-123456',
    matchTickMs: 40,
    economyTickMs: 120,
    disconnectGraceMs: 2000
  });
  t.after(async () => srv.stop());

  const p1 = new TestWsClient(srv.port);
  const p2 = new TestWsClient(srv.port);
  const p3 = new TestWsClient(srv.port);
  const p4 = new TestWsClient(srv.port);
  await Promise.all([p1.connect(), p2.connect(), p3.connect(), p4.connect()]);
  t.after(() => {
    p1.close();
    p2.close();
    p3.close();
    p4.close();
  });

  p1.send({ type: 'AUTH', displayName: 'Tariq', preferredColorHex: '#D4AF37' });
  p2.send({ type: 'AUTH', displayName: 'Zayd', preferredColorHex: '#2E7D32' });
  p3.send({ type: 'AUTH', displayName: 'Khalid', preferredColorHex: '#1E88E5' });
  p4.send({ type: 'AUTH', displayName: 'Baybars', preferredColorHex: '#C62828' });
  await Promise.all([
    p1.waitFor((m) => m.type === 'AUTH_OK'),
    p2.waitFor((m) => m.type === 'AUTH_OK'),
    p3.waitFor((m) => m.type === 'AUTH_OK'),
    p4.waitFor((m) => m.type === 'AUTH_OK')
  ]);

  // Quick match join + cancel + pair
  p1.send({ type: 'QUICK_MATCH', mapPreset: 'TWIN_CANYONS' });
  await p1.waitFor((m) => m.type === 'QUEUE_JOINED');
  p1.send({ type: 'CANCEL_QUICK_MATCH' });
  await p1.waitFor((m) => m.type === 'QUEUE_LEFT');

  // Re-join and pair P1 + P2 in Room 1, and P3 + P4 in concurrent Room 2
  p1.send({ type: 'QUICK_MATCH', mapPreset: 'TWIN_CANYONS' });
  await p1.waitFor((m) => m.type === 'QUEUE_JOINED');
  p2.send({ type: 'QUICK_MATCH', mapPreset: 'TWIN_CANYONS' });
  const q1 = await p1.waitFor((m) => m.type === 'ROOM_JOINED');
  const q2 = await p2.waitFor((m) => m.type === 'ROOM_JOINED');
  assert.equal(q1.room.roomCode, q2.room.roomCode);

  p3.send({ type: 'CREATE_ROOM', isPrivate: true, mapPreset: 'DESERT_SIEGE', matchDurationSec: 300 });
  const r2Created = await p3.waitFor((m) => m.type === 'ROOM_CREATED');
  p4.send({ type: 'JOIN_ROOM', roomCode: r2Created.room.roomCode });
  await p4.waitFor((m) => m.type === 'ROOM_JOINED');

  p1.send({ type: 'SET_READY', ready: true });
  p2.send({ type: 'SET_READY', ready: true });
  await p1.waitFor((m) => m.type === 'ROOM_STATE' && m.room.players.every((p) => p.ready));
  p1.send({ type: 'START_MATCH' });

  p3.send({ type: 'SET_READY', ready: true });
  p4.send({ type: 'SET_READY', ready: true });
  await p3.waitFor((m) => m.type === 'ROOM_STATE' && m.room.players.every((p) => p.ready));
  p3.send({ type: 'START_MATCH' });

  const [m1, m3] = await Promise.all([
    p1.waitFor((m) => m.type === 'MATCH_STARTED'),
    p3.waitFor((m) => m.type === 'MATCH_STARTED')
  ]);
  assert.notEqual(m1.matchId, m3.matchId);

  await p1.waitFor((m) => m.type === 'MATCH_SNAPSHOT');
  await p2.waitFor((m) => m.type === 'MATCH_SNAPSHOT');
  await p3.waitFor((m) => m.type === 'MATCH_SNAPSHOT');

  // Prototype-key injection & invalid command checks
  p1.send({ type: 'PLACE_BUILDING', cmdId: 'proto-b', buildingType: 'constructor', gridX: 2, gridY: 18 });
  const protoB = await p1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'proto-b');
  assert.equal(protoB.code, 'INVALID_BUILDING');

  p1.send({ type: 'SET_POLICY', cmdId: 'proto-p', tradePolicy: 'toString' });
  const protoP = await p1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'proto-p');
  assert.equal(protoP.code, 'INVALID_POLICY');

  p1.send({ type: 'SET_RATIONS', cmdId: 'proto-r', rationLevel: '__proto__' });
  const protoR = await p1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'proto-r');
  assert.equal(protoR.code, 'INVALID_RATIONS');

  p1.send({ type: 'SET_FORMATION', cmdId: 'proto-f', formation: 'valueOf' });
  const protoF = await p1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'proto-f');
  assert.equal(protoF.code, 'INVALID_FORMATION');

  // Place House, upgrade existing barracks after economy ticks, toggle, demolish, policies
  p1.send({ type: 'PLACE_BUILDING', cmdId: 'h1', buildingType: 'HOUSE', gridX: 2, gridY: 18 });
  await p1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'h1');

  p1.send({ type: 'UPGRADE_BUILDING', cmdId: 'upg-barracks', buildingId: 'barracks_s1' });
  await p1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'upg-barracks');

  p1.send({ type: 'TOGGLE_BUILDING', cmdId: 'tog-farm', buildingId: 'farm_s1' });
  await p1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'tog-farm');

  p1.send({ type: 'DEMOLISH_BUILDING', cmdId: 'dem-farm', buildingId: 'farm_s1' });
  await p1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'dem-farm');

  p1.send({ type: 'SET_POLICY', cmdId: 'pol-1', tradePolicy: 'LOW_TAX' });
  await p1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'pol-1');
  p1.send({ type: 'SET_RATIONS', cmdId: 'rat-1', rationLevel: 'EXTRA_RATIONS' });
  await p1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'rat-1');

  // Verify room 1 reflects upgrade & demolish while concurrent room 2 still has intact farm_s1!
  const r1Check = await p1.waitFor(
    (m) =>
      m.type === 'MATCH_SNAPSHOT' &&
      m.buildings.some((b) => b.id === 'barracks_s1' && b.level === 2) &&
      !m.buildings.some((b) => b.id === 'farm_s1')
  );
  assert.equal(r1Check.players[1].tradePolicy, 'LOW_TAX');
  assert.equal(r1Check.players[1].rationLevel, 'EXTRA_RATIONS');

  const r2Check = await p3.waitFor((m) => m.type === 'MATCH_SNAPSHOT');
  assert.ok(r2Check.buildings.some((b) => b.id === 'farm_s1'));

  // Order P1 army to attack P2's gatehouse & verify real combat damage syncs across P1 & P2
  p1.send({
    type: 'ATTACK_TARGET',
    cmdId: 'siege-gate',
    unitIds: ['u_s1_1', 'u_s1_2', 'u_s1_3', 'u_s1_4'],
    targetBuildingId: 'gate_s2_1'
  });
  await p1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'siege-gate');

  const damagedGateSnap = await p2.waitFor(
    (m) =>
      m.type === 'MATCH_SNAPSHOT' &&
      (
        !m.buildings.some((b) => b.id === 'gate_s2_1') ||
        m.buildings.some((b) => b.id === 'gate_s2_1' && b.hp < b.maxHp)
      ),
    10000
  );
  assert.ok(damagedGateSnap.stats[1].damageDealt > 0);
});

test('Rate limiting blocks floods cleanly', async (t) => {
  const srv = await startMultiplayerServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: '',
    sessionSecret: 'test-rate-limit-secret-1234567890'
  });
  t.after(async () => srv.stop());

  const c = new TestWsClient(srv.port);
  await c.connect();
  t.after(() => c.close());

  c.send({ type: 'AUTH', displayName: 'Spammer' });
  await c.waitFor((m) => m.type === 'AUTH_OK');

  for (let i = 0; i < 65; i++) {
    c.send({ type: 'PING', clientTimeMs: i });
  }
  const rateErr = await c.waitFor((m) => m.type === 'ERROR' && m.code === 'RATE_LIMITED');
  assert.equal(rateErr.code, 'RATE_LIMITED');
});

test('MatchSimulation A* pathfinding navigates around oasis/buildings and resumes attack-move after wall breach', () => {
  const sim = new MatchSimulation({
    matchId: 'nav_test_1',
    roomCode: 'NAV123',
    mapPreset: 'OASIS_CROSSROADS',
    maxDurationSec: 600,
    players: [
      { playerId: 'p1', displayName: 'One', factionColor: '#D4AF37', kingdomTitle: 'Gold', slot: 1 },
      { playerId: 'p2', displayName: 'Two', factionColor: '#1E88E5', kingdomTitle: 'Blue', slot: 2 }
    ]
  });

  // Issue cross-map attack move across center oasis
  const mvRes = sim.applyCommand('p1', {
    type: 'MOVE_UNITS',
    cmdId: 'nav-mv-1',
    unitIds: ['u_s1_1', 'u_s1_2', 'u_s1_3', 'u_s1_4'],
    targetX: 18,
    targetY: 5,
    formation: 'LINE',
    attackMove: true
  });
  assert.equal(mvRes.ok, true);

  let engagedGateOrWall = false;
  for (let i = 0; i < 300; i++) {
    sim.step(100);
    const u1 = sim.units.find((u) => u.id === 'u_s1_1');
    if (u1) {
      const tile = sim.tiles[Math.round(u1.gridY) * 24 + Math.round(u1.gridX)];
      assert.notEqual(tile?.type, 'OASIS_WATER', 'Unit should pathfind around OASIS_WATER');
      if (u1.targetBuildingId === 'gate_s2_1' || u1.targetBuildingId === 'wall_s2_1' || u1.targetBuildingId === 'wall_s2_2') {
        engagedGateOrWall = true;
      }
    }
  }
  assert.ok(engagedGateOrWall || sim.status === 'FINISHED' || sim.statsBySlot[1].damageDealt > 0);
});

test('v0.8 MatchSimulation executes gate, repair, cancel, forge, tier upgrade, equip, and ammo commands', () => {
  const sim = new MatchSimulation({
    matchId: 'v08_sim_1',
    roomCode: 'V08SIM',
    mapPreset: 'OASIS_CROSSROADS',
    maxDurationSec: 600,
    players: [
      { playerId: 'p1', displayName: 'One', factionColor: '#D4AF37', kingdomTitle: 'Gold', slot: 1 },
      { playerId: 'p2', displayName: 'Two', factionColor: '#1E88E5', kingdomTitle: 'Blue', slot: 2 }
    ]
  });

  const p1 = sim.playerStates[1];
  p1.resources = {
    ...p1.resources,
    wood: 800,
    stone: 800,
    food: 600,
    gold: 1500,
    iron: 600,
    tools: 200,
    weapons: 20
  };

  // Add an operational Smithy and an uncompleted Farm for slot 1
  sim.buildings.push({
    id: 'smithy_v08_1',
    type: 'SMITHY',
    ownerSlot: 1,
    gridX: 2,
    gridY: 16,
    level: 1,
    hp: 300,
    maxHp: 300,
    buildTicksCompleted: 99,
    isActive: true,
    isGateOpen: true,
    burnRemainingSec: 0
  });
  sim.buildings.push({
    id: 'farm_wip_v08',
    type: 'FARM',
    ownerSlot: 1,
    gridX: 4,
    gridY: 16,
    level: 1,
    hp: 100,
    maxHp: 200,
    buildTicksCompleted: 0,
    isActive: true,
    isGateOpen: true,
    burnRemainingSec: 0
  });

  // 1. Toggle gate open/closed
  const gate = sim.buildings.find((b) => b.ownerSlot === 1 && b.type.includes('GATE'));
  assert.ok(gate, 'Expected slot 1 starter gate');
  const initialGateOpen = gate.isGateOpen !== false;
  const gateRes = sim.applyCommand('p1', { type: 'TOGGLE_GATE', cmdId: 'v08-gate-1', buildingId: gate.id });
  assert.equal(gateRes.ok, true);
  assert.equal(gate.isGateOpen, !initialGateOpen);

  // 2. Repair damaged keep and extinguish fire
  const keep = sim.buildings.find((b) => b.ownerSlot === 1 && b.type === 'MAIN_KEEP');
  assert.ok(keep);
  keep.hp = Math.floor(keep.maxHp * 0.5);
  keep.burnRemainingSec = 6;
  const repRes = sim.applyCommand('p1', { type: 'REPAIR_BUILDING', cmdId: 'v08-rep-1', buildingId: keep.id });
  assert.equal(repRes.ok, true);
  assert.equal(keep.hp, keep.maxHp);
  assert.equal(keep.burnRemainingSec, 0);

  // 3. Cancel in-progress construction refunds resources and removes building
  const goldBeforeCancel = p1.resources.gold;
  const woodBeforeCancel = p1.resources.wood;
  const cancelRes = sim.applyCommand('p1', { type: 'CANCEL_CONSTRUCTION', cmdId: 'v08-can-1', buildingId: 'farm_wip_v08' });
  assert.equal(cancelRes.ok, true);
  assert.equal(sim.buildings.some((b) => b.id === 'farm_wip_v08'), false);
  assert.ok(p1.resources.gold >= goldBeforeCancel && p1.resources.wood >= woodBeforeCancel);

  // 4. Forge weapon and advance simulation until forged
  const beforeSword = p1.armory.stock.LONG_SWORD || 0;
  const forgeRes = sim.applyCommand('p1', { type: 'FORGE_WEAPON', cmdId: 'v08-frg-1', weaponType: 'LONG_SWORD' });
  assert.equal(forgeRes.ok, true);
  for (let i = 0; i < 200; i++) sim.step(100);
  assert.ok((p1.armory.stock.LONG_SWORD || 0) > beforeSword, 'Forged LONG_SWORD should enter armory stock');

  // 5. Upgrade weapon tier from 1 to 2
  const upgRes = sim.applyCommand('p1', { type: 'UPGRADE_WEAPON_TIER', cmdId: 'v08-upg-1', category: 'INFANTRY_MELEE' });
  assert.equal(upgRes.ok, true);
  assert.equal(p1.armory.tierByCategory.INFANTRY_MELEE, 2);

  // 6. Equip forged weapon onto a compatible swordsman
  const swordsman = sim.units.find((u) => u.ownerSlot === 1 && u.type === 'SWORDSMAN' && u.hp > 0);
  assert.ok(swordsman, 'Expected slot 1 swordsman');
  const eqRes = sim.applyCommand('p1', {
    type: 'EQUIP_UNIT',
    cmdId: 'v08-eqp-1',
    weaponType: 'LONG_SWORD',
    unitIds: [swordsman.id]
  });
  assert.equal(eqRes.ok, true);
  assert.equal(swordsman.equippedWeapon, 'LONG_SWORD');

  // 7. Set active ammunition type
  const ammoRes = sim.applyCommand('p1', { type: 'SET_AMMO_TYPE', cmdId: 'v08-ammo-1', ammoType: 'FIRE_ARROWS' });
  assert.equal(ammoRes.ok, true);
  assert.equal(p1.armory.activeAmmoType, 'FIRE_ARROWS');
});

test('Live WebSocket v0.8 Armory, Forge, Tier Upgrade, Equip, Ammo, Gate, Cancel & Repair Sync', async (t) => {
  const srv = await startMultiplayerServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: '',
    sessionSecret: 'test-v08-live-ws-secret-1234567890',
    matchTickMs: 40,
    economyTickMs: 120,
    disconnectGraceMs: 2000
  });
  t.after(async () => srv.stop());

  const c1 = new TestWsClient(srv.port);
  const c2 = new TestWsClient(srv.port);
  await Promise.all([c1.connect(), c2.connect()]);
  t.after(() => {
    c1.close();
    c2.close();
  });

  c1.send({ type: 'AUTH', displayName: 'Forgemaster', preferredColorHex: '#D4AF37' });
  c2.send({ type: 'AUTH', displayName: 'SiegeLord', preferredColorHex: '#1E88E5' });
  await Promise.all([
    c1.waitFor((m) => m.type === 'AUTH_OK'),
    c2.waitFor((m) => m.type === 'AUTH_OK')
  ]);

  c1.send({ type: 'CREATE_ROOM', isPrivate: true, mapPreset: 'OASIS_CROSSROADS', matchDurationSec: 600 });
  const created = await c1.waitFor((m) => m.type === 'ROOM_CREATED');
  c2.send({ type: 'JOIN_ROOM', roomCode: created.room.roomCode });
  await c2.waitFor((m) => m.type === 'ROOM_JOINED');

  c1.send({ type: 'SET_READY', ready: true });
  c2.send({ type: 'SET_READY', ready: true });
  await c1.waitFor((m) => m.type === 'ROOM_STATE' && m.room.players.every((p) => p.ready));
  c1.send({ type: 'START_MATCH' });

  await Promise.all([
    c1.waitFor((m) => m.type === 'MATCH_SNAPSHOT'),
    c2.waitFor((m) => m.type === 'MATCH_SNAPSHOT')
  ]);

  // 1. Toggle starter gate open/closed and verify sync to opponent
  c1.send({ type: 'TOGGLE_GATE', cmdId: 'ws-gate-1', buildingId: 'gate_s1_1' });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-gate-1');
  await c2.waitFor(
    (m) =>
      (m.type === 'MATCH_SNAPSHOT' && m.buildings.some((b) => b.id === 'gate_s1_1' && b.isGateOpen === false)) ||
      (m.type === 'MATCH_DELTA' && m.updatedBuildings.some((b) => b.id === 'gate_s1_1' && b.isGateOpen === false))
  );

  // 2. Reject repair on undamaged building
  c1.send({ type: 'REPAIR_BUILDING', cmdId: 'ws-rep-bad', buildingId: 'keep_s1' });
  const badRep = await c1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'ws-rep-bad');
  assert.equal(badRep.code, 'NOT_DAMAGED');

  // 3. Place ARCHERY_RANGE, IRON_MINE, and QUARRY (then cancel QUARRY mid-construction)
  c1.send({ type: 'PLACE_BUILDING', cmdId: 'ws-range', buildingType: 'ARCHERY_RANGE', gridX: 2, gridY: 18 });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-range');

  c1.send({ type: 'PLACE_BUILDING', cmdId: 'ws-mine', buildingType: 'IRON_MINE', gridX: 2, gridY: 19 });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-mine');

  c1.send({ type: 'PLACE_BUILDING', cmdId: 'ws-quarry', buildingType: 'QUARRY', gridX: 2, gridY: 20 });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-quarry');

  const quarrySnap = await c1.waitFor(
    (m) =>
      (m.type === 'MATCH_SNAPSHOT' && m.buildings.find((b) => b.type === 'QUARRY' && b.ownerSlot === 1)) ||
      (m.type === 'MATCH_DELTA' && m.updatedBuildings.find((b) => b.type === 'QUARRY' && b.ownerSlot === 1))
  );
  const quarryBld = (quarrySnap.buildings || quarrySnap.updatedBuildings).find((b) => b.type === 'QUARRY' && b.ownerSlot === 1);
  assert.ok(quarryBld);

  c1.send({ type: 'CANCEL_CONSTRUCTION', cmdId: 'ws-cancel-q', buildingId: quarryBld.id });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-cancel-q');
  await c2.waitFor(
    (m) =>
      (m.type === 'MATCH_DELTA' && m.removedBuildingIds.includes(quarryBld.id)) ||
      (m.type === 'MATCH_SNAPSHOT' && !m.buildings.some((b) => b.id === quarryBld.id))
  );

  // 4. Reject INFANTRY_MELEE tier upgrade without SMITHY/ARMORY
  c1.send({ type: 'UPGRADE_WEAPON_TIER', cmdId: 'ws-upg-nosmithy', category: 'INFANTRY_MELEE' });
  const noSmithy = await c1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'ws-upg-nosmithy');
  assert.equal(noSmithy.code, 'NO_SMITHY');

  // 5. P2 orders units to attack P1's gatehouse so P1 can repair it once damaged
  c2.send({
    type: 'ATTACK_TARGET',
    cmdId: 'ws-atk-gate',
    unitIds: ['u_s2_1', 'u_s2_2', 'u_s2_3', 'u_s2_4'],
    targetBuildingId: 'gate_s1_1'
  });
  await c2.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-atk-gate');

  // Wait until ARCHERY_RANGE completes, IRON_MINE completes & yields >= 7 iron, and gold >= 95
  await c1.waitFor(
    (m) => {
      const p1 = m.players?.[1];
      const hasRange = m.type === 'MATCH_SNAPSHOT'
        ? m.buildings.some((b) => b.ownerSlot === 1 && b.type === 'ARCHERY_RANGE' && b.buildTicksCompleted >= 2)
        : false;
      return hasRange && p1 && (p1.resources?.iron || 0) >= 8 && (p1.resources?.gold || 0) >= 100;
    },
    8000
  );

  // 6. Forge BASIC_BOW + Upgrade RANGED_WEAPON tier over live WS
  c1.send({ type: 'FORGE_WEAPON', cmdId: 'ws-forge-bow', weaponType: 'BASIC_BOW' });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-forge-bow');

  c1.send({ type: 'UPGRADE_WEAPON_TIER', cmdId: 'ws-upg-ranged', category: 'RANGED_WEAPON' });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-upg-ranged');

  // Wait until BASIC_BOW finishes crafting into armory stock
  await c1.waitFor(
    (m) => (m.players?.[1]?.armory?.stock?.BASIC_BOW || 0) >= 1,
    6000
  );

  // 7. Reject equipping BASIC_BOW onto Swordsman, then equip onto Archer + switch ammo to FIRE_ARROWS
  c1.send({ type: 'EQUIP_UNIT', cmdId: 'ws-eq-bad', weaponType: 'BASIC_BOW', unitIds: ['u_s1_1'] });
  const badEq = await c1.waitFor((m) => m.type === 'COMMAND_REJECTED' && m.cmdId === 'ws-eq-bad');
  assert.equal(badEq.code, 'CANNOT_EQUIP');

  c1.send({ type: 'EQUIP_UNIT', cmdId: 'ws-eq-good', weaponType: 'BASIC_BOW', unitIds: ['u_s1_3'] });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-eq-good');

  c1.send({ type: 'SET_AMMO_TYPE', cmdId: 'ws-ammo-fire', ammoType: 'FIRE_ARROWS' });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-ammo-fire');

  // Wait for gate damage, then repair it via REPAIR_BUILDING
  await c1.waitFor(
    (m) =>
      m.type === 'MATCH_SNAPSHOT' &&
      m.buildings.some((b) => b.id === 'gate_s1_1' && b.hp < b.maxHp),
    10000
  );
  c1.send({ type: 'REPAIR_BUILDING', cmdId: 'ws-rep-gate', buildingId: 'gate_s1_1' });
  await c1.waitFor((m) => m.type === 'COMMAND_ACK' && m.cmdId === 'ws-rep-gate');

  // Verify opponent snapshot observes full v0.8 synchronized state
  const syncedOnC2 = await c2.waitFor(
    (m) =>
      m.type === 'MATCH_SNAPSHOT' &&
      m.players?.[1]?.armory?.tierByCategory?.RANGED_WEAPON === 2 &&
      m.players?.[1]?.armory?.activeAmmoType === 'FIRE_ARROWS' &&
      m.units.some((u) => u.id === 'u_s1_3' && u.equippedWeapon === 'BASIC_BOW' && u.ammoType === 'FIRE_ARROWS' && u.weaponTier === 2) &&
      m.buildings.some((b) => b.id === 'gate_s1_1' && b.hp === b.maxHp),
    6000
  );
  assert.ok(syncedOnC2.serverTick > 1);
});

test('v0.9 Phase C MatchSimulation supply priority, auto-supply toggle, and reservation locks', () => {
  const sim = new MatchSimulation({
    matchId: 'v09_supply_1',
    roomCode: 'SUP009',
    mapPreset: 'OASIS_CROSSROADS',
    maxDurationSec: 600,
    players: [
      { playerId: 'p1', displayName: 'One', factionColor: '#D4AF37', kingdomTitle: 'Gold', slot: 1 },
      { playerId: 'p2', displayName: 'Two', factionColor: '#1E88E5', kingdomTitle: 'Blue', slot: 2 }
    ]
  });

  const p1 = sim.playerStates[1];
  p1.armory.stock.LONG_SWORD = 2;

  const keep = sim.buildings.find((b) => b.ownerSlot === 1 && b.type === 'MAIN_KEEP');
  assert.ok(keep);
  sim.buildings.push({
    id: 'depot_v09_1',
    type: 'SUPPLY_DEPOT',
    ownerSlot: 1,
    gridX: keep.gridX + 2,
    gridY: keep.gridY,
    level: 1,
    hp: 300,
    maxHp: 300,
    buildTicksCompleted: 99,
    isActive: true,
    isGateOpen: true,
    burnRemainingSec: 0
  });

  const resLock = sim.applyCommand('p1', {
    type: 'RESERVE_WEAPON',
    cmdId: 'v09-res-1',
    weaponType: 'LONG_SWORD',
    count: 1
  });
  assert.equal(resLock.ok, true);
  assert.equal(p1.armory.reservedStock.LONG_SWORD, 1);

  const prioRes = sim.applyCommand('p1', {
    type: 'SET_SUPPLY_PRIORITY',
    cmdId: 'v09-prio-1',
    priority: 'FRONTLINE_MELEE'
  });
  assert.equal(prioRes.ok, true);
  assert.equal(p1.armory.supplyPriority, 'FRONTLINE_MELEE');

  // Position a swordsman near keep_s1 / depot and step until periodic auto-supply triggers
  const s1 = sim.units.find((u) => u.ownerSlot === 1 && u.type === 'SWORDSMAN');
  assert.ok(s1);
  s1.gridX = keep.gridX + 0.5;
  s1.gridY = keep.gridY + 0.5;

  for (let i = 0; i < 20; i++) sim.step(100);
  assert.equal(s1.equippedWeapon, 'LONG_SWORD');
  assert.equal(p1.armory.stock.LONG_SWORD, 1, 'Reserved LONG_SWORD must remain locked in armory');

  const togRes = sim.applyCommand('p1', {
    type: 'TOGGLE_AUTO_SUPPLY',
    cmdId: 'v09-auto-off',
    enabled: false
  });
  assert.equal(togRes.ok, true);
  assert.equal(p1.armory.autoDistributeEnabled, false);
});

test('v0.9 Phase I MatchSimulation garrison volleys, collapse ejection, siege docking, fire spread, and smooth gates', () => {
  const sim = new MatchSimulation({
    matchId: 'v09_combat_1',
    roomCode: 'GAR009',
    mapPreset: 'DESERT_SIEGE',
    maxDurationSec: 600,
    players: [
      { playerId: 'p1', displayName: 'One', factionColor: '#D4AF37', kingdomTitle: 'Gold', slot: 1 },
      { playerId: 'p2', displayName: 'Two', factionColor: '#1E88E5', kingdomTitle: 'Blue', slot: 2 }
    ]
  });

  // 1. Place two constructed wooden walls for slot 1: one to garrison, one adjacent for fire spread
  sim.buildings.push(
    {
      id: 'wall_gar_1',
      type: 'CASTLE_WALL',
      ownerSlot: 1,
      gridX: 8,
      gridY: 12,
      level: 1,
      hp: 230,
      maxHp: 230,
      buildTicksCompleted: 99,
      isActive: true,
      isGateOpen: true,
      gateOpenProgress: 1,
      burnRemainingSec: 0,
      fireIntensity: 0,
      repairProgress: 0,
      garrisonedUnitIds: []
    },
    {
      id: 'wood_burn_src',
      type: 'WOODEN_WALL',
      ownerSlot: 1,
      gridX: 11,
      gridY: 2,
      level: 1,
      hp: 135,
      maxHp: 135,
      buildTicksCompleted: 99,
      isActive: true,
      isGateOpen: true,
      gateOpenProgress: 1,
      burnRemainingSec: 6.5,
      fireIntensity: 1.15,
      repairProgress: 0,
      garrisonedUnitIds: []
    },
    {
      id: 'wood_burn_nbr',
      type: 'WOODEN_WALL',
      ownerSlot: 1,
      gridX: 12,
      gridY: 2,
      level: 1,
      hp: 135,
      maxHp: 135,
      buildTicksCompleted: 99,
      isActive: true,
      isGateOpen: true,
      gateOpenProgress: 1,
      burnRemainingSec: 0,
      fireIntensity: 0,
      repairProgress: 0,
      garrisonedUnitIds: []
    }
  );

  // Move two P1 archers near wall_gar_1 and upgrade wall to level 2 so cap >= 1 -> upgrade wall to level 3 or garrison gatehouse
  const gate1 = sim.buildings.find((b) => b.ownerSlot === 1 && b.type.includes('GATE'));
  assert.ok(gate1);
  gate1.gridX = 8;
  gate1.gridY = 14;
  gate1.level = 2;

  const archer1 = sim.units.find((u) => u.ownerSlot === 1 && u.type === 'ARCHER');
  assert.ok(archer1);
  archer1.gridX = 8.4;
  archer1.gridY = 14.3;

  // Close gate smoothly and verify gateOpenProgress interpolates cleanly
  const gateClose = sim.applyCommand('p1', { type: 'TOGGLE_GATE', cmdId: 'v09-gate-close', buildingId: gate1.id });
  assert.equal(gateClose.ok, true);
  sim.step(100);
  assert.ok(gate1.gateOpenProgress < 1 && gate1.gateOpenProgress >= 0, 'gateOpenProgress should animate smoothly toward 0');

  // Garrison archer into gate1 and fire upon an enemy intruder within extended range
  const garRes = sim.applyCommand('p1', {
    type: 'GARRISON_BUILDING',
    cmdId: 'v09-gar-1',
    buildingId: gate1.id,
    unitIds: [archer1.id]
  });
  assert.equal(garRes.ok, true);
  assert.equal(archer1.garrisonedBuildingId, gate1.id);
  assert.ok(gate1.garrisonedUnitIds.includes(archer1.id));

  const enemyTarget = sim.units.find((u) => u.ownerSlot === 2 && u.type === 'SWORDSMAN');
  assert.ok(enemyTarget);
  enemyTarget.gridX = 12.2;
  enemyTarget.gridY = 14.0;
  const enemyStartHp = enemyTarget.hp;

  // Advance simulation: garrisoned gate shoots enemy AND fire spreads from wood_burn_src -> wood_burn_nbr
  for (let i = 0; i < 20; i++) sim.step(100);
  const nbr = sim.buildings.find((b) => b.id === 'wood_burn_nbr');
  assert.ok(nbr && nbr.burnRemainingSec > 0, 'Adjacent flammable building should catch controlled fire');
  assert.ok(enemyTarget.hp < enemyStartHp || sim.projectiles.some((p) => p.ownerSlot === 1 && p.targetUnitId === enemyTarget.id));

  // Verify wire snapshot includes v0.9 garrison and fire fields
  const snap = sim.buildSnapshot();
  const wireGate = snap.buildings.find((b) => b.id === gate1.id);
  const wireArcher = snap.units.find((u) => u.id === archer1.id);
  assert.ok(wireGate.garrisonedUnitIds.includes(archer1.id));
  assert.equal(wireArcher.garrisonedBuildingId, gate1.id);

  // Ungarrison restores mobile archer cleanly
  const ungarRes = sim.applyCommand('p1', { type: 'UNGARRISON_BUILDING', cmdId: 'v09-ungar-1', buildingId: gate1.id });
  assert.equal(ungarRes.ok, true);
  assert.equal(archer1.garrisonedBuildingId, null);
  assert.equal(gate1.garrisonedUnitIds.length, 0);

  // 2. Test Siege Tower docking against enemy wall
  const enemyWall = sim.buildings.find((b) => b.ownerSlot === 2 && (b.type === 'CASTLE_WALL' || b.type === 'GATEHOUSE'));
  assert.ok(enemyWall);
  const siegeTower = {
    id: 'u1_siege_twr_test',
    type: 'SIEGE_TOWER',
    ownerSlot: 1,
    gridX: enemyWall.gridX - 1.1,
    gridY: enemyWall.gridY,
    hp: 420,
    maxHp: 420,
    damage: 34,
    attackRange: 2.8,
    moveSpeed: 0.96,
    attackCooldown: 1.85,
    armor: 14,
    cooldownRemaining: 0,
    animState: 'WALKING',
    animPhase: 0,
    facingDirX: 1,
    facingDirY: 0,
    commandState: 'ATTACK_TARGET',
    formation: 'LINE',
    targetGridX: null,
    targetGridY: null,
    targetUnitId: null,
    targetBuildingId: enemyWall.id,
    equippedWeapon: null,
    equippedShield: null,
    equippedArmor: null,
    ammoType: 'STANDARD_ARROWS',
    weaponTier: 1,
    shieldTier: 1,
    armorTier: 1,
    garrisonedBuildingId: null,
    dockedBuildingId: null,
    siegePayloadDeployed: false,
    siegeState: 'MOBILE'
  };
  sim.units.push(siegeTower);
  const unitCountBeforeDock = sim.units.length;
  sim.step(100);
  assert.equal(siegeTower.dockedBuildingId, enemyWall.id);
  assert.equal(siegeTower.siegePayloadDeployed, true);
  assert.equal(siegeTower.siegeState, 'DOCKED');
  assert.equal(sim.units.length, unitCountBeforeDock + 2, 'Docked Siege Tower should deploy 2 stormers');

  // 3. Test Collapse Ejection when garrisoned wall collapses
  sim.applyCommand('p1', {
    type: 'GARRISON_BUILDING',
    cmdId: 'v09-gar-collapse',
    buildingId: 'wall_gar_1',
    unitIds: [archer1.id]
  });
  archer1.gridX = 8.0;
  archer1.gridY = 12.0;
  // Re-verify archer is inside wall_gar_1 if within range (wall_gar_1 has cap 1)
  if (archer1.garrisonedBuildingId === 'wall_gar_1') {
    const wallGar = sim.buildings.find((b) => b.id === 'wall_gar_1');
    wallGar.hp = 1;
    // Place burning or direct hit on wall_gar_1 via enemy melee
    const enemyBasher = sim.units.find((u) => u.ownerSlot === 2 && u.hp > 0);
    enemyBasher.gridX = 8.4;
    enemyBasher.gridY = 12.0;
    enemyBasher.commandState = 'ATTACK_TARGET';
    enemyBasher.targetUnitId = null;
    enemyBasher.targetBuildingId = 'wall_gar_1';
    enemyBasher.cooldownRemaining = 0;
    for (let i = 0; i < 6; i++) sim.step(100);
    assert.equal(sim.buildings.some((b) => b.id === 'wall_gar_1'), false);
    assert.equal(archer1.garrisonedBuildingId, null, 'Archer must be ejected safely when wall collapses');
    assert.ok(archer1.hp >= 8);
  }
});

test('Phase 1 security: production requires SESSION_SECRET >= 32 chars, defaults ALLOWED_ORIGINS safely, and serves /healthz', async (t) => {
  await assert.rejects(
    () => startMultiplayerServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: '',
      nodeEnv: 'production',
      sessionSecret: 'too-short'
    }),
    /SESSION_SECRET/
  );

  const srv = await startMultiplayerServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: '',
    nodeEnv: 'production',
    sessionSecret: 'a-very-secure-production-secret-at-least-32-bytes!'
  });
  t.after(async () => srv.stop());

  const res = await fetch(`http://127.0.0.1:${srv.port}/healthz`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');

  // Browser Origin not allowlisted is rejected in production default (no wildcard '*')
  const badOriginClient = new TestWsClient(srv.port, { origin: 'https://evil.example' });
  await assert.rejects(() => badOriginClient.connect());
});






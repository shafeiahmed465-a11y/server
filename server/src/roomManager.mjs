import crypto from 'node:crypto';
import { MAP_PRESETS, PROTOCOL_VERSION } from './gameConstants.mjs';
import { sanitizeColorHex, sanitizeDisplayName } from './auth.mjs';
import { MatchSimulation } from './matchSimulation.mjs';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function hasOwn(obj, key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

function generateInviteCode() {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return code;
}

export class RoomManager {
  constructor(
    authStore,
    {
      matchTickMs = 100,
      economyTickMs = 2000,
      disconnectGraceMs = 45000,
      roomExpiryMs = 600000
    } = {}
  ) {
    this.authStore = authStore;
    this.matchTickMs = matchTickMs;
    this.economyTickMs = economyTickMs;
    this.disconnectGraceMs = disconnectGraceMs;
    this.roomExpiryMs = roomExpiryMs;

    this.rooms = new Map(); // roomCode -> Room
    this.quickMatchQueue = []; // [{ conn, playerId, preferredMap }]
    this.connectionsByPlayerId = new Map(); // playerId -> conn
    this.roomCodeByPlayerId = new Map(); // playerId -> roomCode

    this._simTimer = setInterval(() => this._stepAllMatches(), this.matchTickMs);
    this._simTimer.unref?.();

    this._cleanupTimer = setInterval(() => this._cleanupExpiredRooms(), 15000);
    this._cleanupTimer.unref?.();
  }

  shutdown() {
    clearInterval(this._simTimer);
    clearInterval(this._cleanupTimer);
    for (const room of this.rooms.values()) {
      for (const t of room.disconnectTimers.values()) clearTimeout(t);
      room.disconnectTimers.clear();
    }
    this.rooms.clear();
    this.quickMatchQueue = [];
  }

  getActiveSummary() {
    let lobbyCount = 0;
    let activeMatches = 0;
    for (const r of this.rooms.values()) {
      if (r.status === 'LOBBY') lobbyCount += 1;
      else if (r.status === 'IN_GAME') activeMatches += 1;
    }
    return {
      roomsTotal: this.rooms.size,
      lobbiesOpen: lobbyCount,
      activeMatches,
      queueWaiting: this.quickMatchQueue.length
    };
  }

  handleMessage(conn, rawText) {
    if (!conn.consumeRateLimit(1)) {
      conn.sendJson({ type: 'ERROR', code: 'RATE_LIMITED', message: 'Too many requests.' });
      return;
    }
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      conn.sendJson({ type: 'ERROR', code: 'INVALID_JSON', message: 'Malformed JSON.' });
      return;
    }
    if (!msg || typeof msg.type !== 'string') {
      conn.sendJson({ type: 'ERROR', code: 'INVALID_MESSAGE', message: 'Missing message type.' });
      return;
    }

    // Ping / latency echo allowed before auth
    if (msg.type === 'PING') {
      conn.sendJson({
        type: 'PONG',
        v: PROTOCOL_VERSION,
        clientTimeMs: msg.clientTimeMs || Date.now(),
        serverTimeMs: Date.now()
      });
      return;
    }

    if (msg.type === 'AUTH') {
      this._handleAuth(conn, msg);
      return;
    }

    if (!conn.playerId) {
      conn.sendJson({ type: 'ERROR', code: 'UNAUTHENTICATED', message: 'Authenticate first.' });
      return;
    }

    switch (msg.type) {
      case 'UPDATE_PROFILE':
        this._handleUpdateProfile(conn, msg);
        break;
      case 'CREATE_ROOM':
        this._handleCreateRoom(conn, msg);
        break;
      case 'JOIN_ROOM':
        this._handleJoinRoom(conn, msg);
        break;
      case 'QUICK_MATCH':
        this._handleQuickMatch(conn, msg);
        break;
      case 'CANCEL_QUICK_MATCH':
        this._removeFromQueue(conn.playerId);
        conn.sendJson({ type: 'QUEUE_LEFT', v: PROTOCOL_VERSION });
        break;
      case 'LEAVE_ROOM':
        this._handleLeaveRoom(conn);
        break;
      case 'UPDATE_LOBBY':
        this._handleUpdateLobby(conn, msg);
        break;
      case 'SET_READY':
        this._handleSetReady(conn, msg);
        break;
      case 'START_MATCH':
        this._handleStartMatch(conn);
        break;
      case 'RECONNECT_MATCH':
        this._handleReconnect(conn, msg);
        break;
      case 'REMATCH_VOTE':
        this._handleRematchVote(conn, msg);
        break;
      case 'GET_HISTORY': {
        const recent = this.authStore.getRecentMatches(conn.playerId, 15);
        conn.sendJson({ type: 'MATCH_HISTORY', v: PROTOCOL_VERSION, matches: recent });
        break;
      }
      // Gameplay commands delegated to active MatchSimulation
      case 'PLACE_BUILDING':
      case 'UPGRADE_BUILDING':
      case 'TOGGLE_BUILDING':
      case 'DEMOLISH_BUILDING':
      case 'REPAIR_BUILDING':
      case 'CANCEL_CONSTRUCTION':
      case 'TOGGLE_GATE':
      case 'GARRISON_BUILDING':
      case 'UNGARRISON_BUILDING':
      case 'FORGE_WEAPON':
      case 'UPGRADE_WEAPON_TIER':
      case 'EQUIP_UNIT':
      case 'SET_AMMO_TYPE':
      case 'SET_SUPPLY_PRIORITY':
      case 'TOGGLE_AUTO_SUPPLY':
      case 'RESERVE_WEAPON':
      case 'RECRUIT_UNIT':
      case 'MOVE_UNITS':
      case 'ATTACK_MOVE':
      case 'ATTACK_TARGET':
      case 'HOLD_UNITS':
      case 'SET_FORMATION':
      case 'SET_POLICY':
      case 'SET_RATIONS':
      case 'SURRENDER':
        this._handleGameCommand(conn, msg);
        break;
      default:
        conn.sendJson({ type: 'ERROR', code: 'UNKNOWN_TYPE', message: `Unknown type ${msg.type}` });
    }
  }

  handleDisconnect(conn) {
    const playerId = conn.playerId;
    if (!playerId) return;
    if (this.connectionsByPlayerId.get(playerId) === conn) {
      this.connectionsByPlayerId.delete(playerId);
    }
    this._removeFromQueue(playerId);

    const roomCode = this.roomCodeByPlayerId.get(playerId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.roomCodeByPlayerId.delete(playerId);
      return;
    }

    const player = room.players.find((p) => p.playerId === playerId);
    if (!player) return;

    if (room.status === 'LOBBY' || room.status === 'FINISHED') {
      this._removePlayerFromLobby(room, playerId);
    } else if (room.status === 'IN_GAME' && room.sim) {
      player.connected = false;
      const slot = room.sim.getSlotForPlayer(playerId);
      if (slot && room.sim.playerStates[slot]) {
        room.sim.playerStates[slot].connected = false;
        room.sim.playerStates[slot].disconnectedAtMs = Date.now();
      }
      this._broadcastToRoom(room, {
        type: 'OPPONENT_DISCONNECTED',
        v: PROTOCOL_VERSION,
        playerId,
        slot,
        gracePeriodMs: this.disconnectGraceMs
      }, playerId);

      // Start forfeit timer
      if (room.disconnectTimers.has(playerId)) {
        clearTimeout(room.disconnectTimers.get(playerId));
      }
      const timer = setTimeout(() => {
        room.disconnectTimers.delete(playerId);
        if (room.status === 'IN_GAME' && room.sim && !player.connected) {
          room.sim.forfeitSlot(slot, 'DISCONNECT_TIMEOUT');
          this._finalizeMatchIfNeeded(room);
          this._broadcastToRoom(room, room.sim.buildSnapshot());
        }
      }, this.disconnectGraceMs);
      timer.unref?.();
      room.disconnectTimers.set(playerId, timer);
    }
  }

  _handleAuth(conn, msg) {
    const result = this.authStore.authenticate({
      playerId: msg.playerId,
      token: msg.token,
      displayName: msg.displayName,
      preferredColorHex: msg.preferredColorHex
    });
    const prevConn = this.connectionsByPlayerId.get(result.profile.playerId);
    if (prevConn && prevConn !== conn) {
      prevConn.close(4001, 'Replaced by new session');
    }
    conn.playerId = result.profile.playerId;
    this.connectionsByPlayerId.set(result.profile.playerId, conn);

    const activeRoomCode = this.roomCodeByPlayerId.get(result.profile.playerId) || null;
    const activeRoom = activeRoomCode ? this.rooms.get(activeRoomCode) : null;

    conn.sendJson({
      type: 'AUTH_OK',
      v: PROTOCOL_VERSION,
      profile: result.profile,
      token: result.token,
      activeRoomCode: activeRoom && activeRoom.status === 'IN_GAME' ? activeRoomCode : null
    });
  }

  _handleUpdateProfile(conn, msg) {
    const profile = this.authStore.getProfile(conn.playerId);
    if (!profile) return;
    if (msg.displayName) profile.displayName = sanitizeDisplayName(msg.displayName);
    if (msg.preferredColorHex) profile.preferredColorHex = sanitizeColorHex(msg.preferredColorHex, profile.preferredColorHex);
    this.authStore._persist();
    conn.sendJson({ type: 'PROFILE_UPDATED', v: PROTOCOL_VERSION, profile });
  }

  _createRoomObject({
    hostProfile,
    isPrivate = true,
    mapPreset = 'OASIS_CROSSROADS',
    matchDurationSec = 900
  }) {
    let code = generateInviteCode();
    while (this.rooms.has(code)) {
      code = generateInviteCode();
    }
    const cleanPreset = hasOwn(MAP_PRESETS, mapPreset) ? mapPreset : 'OASIS_CROSSROADS';
    const rawDuration = Number(matchDurationSec);
    const cleanDuration = Number.isFinite(rawDuration) ? Math.max(120, Math.min(3600, Math.trunc(rawDuration))) : 900;

    const room = {
      roomCode: code,
      isPrivate: Boolean(isPrivate),
      hostPlayerId: hostProfile.playerId,
      status: 'LOBBY', // LOBBY | IN_GAME | FINISHED
      mapPreset: cleanPreset,
      matchDurationSec: cleanDuration,
      createdAtMs: Date.now(),
      expiresAtMs: Date.now() + this.roomExpiryMs,
      players: [
        {
          slot: 1,
          playerId: hostProfile.playerId,
          displayName: hostProfile.displayName,
          elo: hostProfile.elo,
          wins: hostProfile.wins,
          losses: hostProfile.losses,
          factionColor: hostProfile.preferredColorHex || '#D4AF37',
          kingdomTitle: `${hostProfile.displayName}'s Citadel`,
          ready: false,
          connected: true,
          rematchAccepted: false
        }
      ],
      sim: null,
      disconnectTimers: new Map(),
      outcomeRecorded: false
    };
    this.rooms.set(code, room);
    this.roomCodeByPlayerId.set(hostProfile.playerId, code);
    return room;
  }

  _roomWire(room) {
    return {
      roomCode: room.roomCode,
      isPrivate: room.isPrivate,
      hostPlayerId: room.hostPlayerId,
      status: room.status,
      mapPreset: room.mapPreset,
      matchDurationSec: room.matchDurationSec,
      expiresAtMs: room.expiresAtMs,
      players: room.players.map((p) => ({
        slot: p.slot,
        playerId: p.playerId,
        displayName: p.displayName,
        elo: p.elo,
        wins: p.wins,
        losses: p.losses,
        factionColor: p.factionColor,
        kingdomTitle: p.kingdomTitle,
        ready: p.ready,
        connected: p.connected,
        rematchAccepted: p.rematchAccepted
      }))
    };
  }

  _handleCreateRoom(conn, msg) {
    this._removeFromQueue(conn.playerId);
    const existingCode = this.roomCodeByPlayerId.get(conn.playerId);
    if (existingCode) {
      const oldRoom = this.rooms.get(existingCode);
      if (oldRoom && oldRoom.status === 'IN_GAME') {
        conn.sendJson({ type: 'ERROR', code: 'ALREADY_IN_MATCH', message: 'Finish or reconnect to your current match.' });
        return;
      }
      if (oldRoom) this._removePlayerFromLobby(oldRoom, conn.playerId);
    }

    const profile = this.authStore.getProfile(conn.playerId);
    const room = this._createRoomObject({
      hostProfile: profile,
      isPrivate: msg.isPrivate !== false,
      mapPreset: msg.mapPreset,
      matchDurationSec: msg.matchDurationSec
    });
    conn.sendJson({
      type: 'ROOM_CREATED',
      v: PROTOCOL_VERSION,
      room: this._roomWire(room)
    });
  }

  _handleJoinRoom(conn, msg) {
    this._removeFromQueue(conn.playerId);
    const code = String(msg.roomCode || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      conn.sendJson({ type: 'ERROR', code: 'ROOM_NOT_FOUND', message: 'Room code not found or expired.' });
      return;
    }

    // Allow reconnect if player already belongs to this room
    const existingMember = room.players.find((p) => p.playerId === conn.playerId);
    if (existingMember) {
      if (room.status === 'IN_GAME') {
        this._handleReconnect(conn, { roomCode: code });
      } else {
        existingMember.connected = true;
        conn.sendJson({ type: 'ROOM_JOINED', v: PROTOCOL_VERSION, room: this._roomWire(room) });
        this._broadcastRoomState(room);
      }
      return;
    }

    if (room.status === 'LOBBY' && Date.now() > room.expiresAtMs) {
      this.rooms.delete(code);
      conn.sendJson({ type: 'ERROR', code: 'ROOM_EXPIRED', message: 'Invite code has expired.' });
      return;
    }
    if (room.status !== 'LOBBY') {
      conn.sendJson({ type: 'ERROR', code: 'MATCH_IN_PROGRESS', message: 'Match already started in that room.' });
      return;
    }
    if (room.players.length >= 2) {
      conn.sendJson({ type: 'ERROR', code: 'ROOM_FULL', message: 'Room already has 2 players.' });
      return;
    }

    // Leave any prior lobby first
    const oldCode = this.roomCodeByPlayerId.get(conn.playerId);
    if (oldCode && oldCode !== code) {
      const oldRoom = this.rooms.get(oldCode);
      if (oldRoom && oldRoom.status !== 'IN_GAME') this._removePlayerFromLobby(oldRoom, conn.playerId);
    }

    const profile = this.authStore.getProfile(conn.playerId);
    const p1Color = room.players[0]?.factionColor;
    let p2Color = profile.preferredColorHex || '#C62828';
    if (p2Color === p1Color) {
      p2Color = p1Color === '#C62828' ? '#1E88E5' : '#C62828';
    }

    room.players.push({
      slot: 2,
      playerId: profile.playerId,
      displayName: profile.displayName,
      elo: profile.elo,
      wins: profile.wins,
      losses: profile.losses,
      factionColor: p2Color,
      kingdomTitle: `${profile.displayName}'s Citadel`,
      ready: false,
      connected: true,
      rematchAccepted: false
    });
    room.expiresAtMs = Date.now() + this.roomExpiryMs;
    this.roomCodeByPlayerId.set(profile.playerId, room.roomCode);

    conn.sendJson({
      type: 'ROOM_JOINED',
      v: PROTOCOL_VERSION,
      room: this._roomWire(room)
    });
    this._broadcastRoomState(room);
  }

  _handleQuickMatch(conn, msg) {
    const existingCode = this.roomCodeByPlayerId.get(conn.playerId);
    if (existingCode) {
      const oldRoom = this.rooms.get(existingCode);
      if (oldRoom && oldRoom.status === 'IN_GAME') {
        conn.sendJson({ type: 'ERROR', code: 'ALREADY_IN_MATCH', message: 'Already in active match.' });
        return;
      }
      if (oldRoom) this._removePlayerFromLobby(oldRoom, conn.playerId);
    }

    this._removeFromQueue(conn.playerId);
    const preferredMap = hasOwn(MAP_PRESETS, msg.mapPreset) ? msg.mapPreset : 'OASIS_CROSSROADS';

    // Pair with first alive queued player
    while (this.quickMatchQueue.length > 0) {
      const opponentEntry = this.quickMatchQueue.shift();
      const oppConn = this.connectionsByPlayerId.get(opponentEntry.playerId);
      if (!oppConn || oppConn.closed || opponentEntry.playerId === conn.playerId) continue;

      const hostProfile = this.authStore.getProfile(opponentEntry.playerId);
      const joinProfile = this.authStore.getProfile(conn.playerId);
      if (!hostProfile || !joinProfile) continue;

      const room = this._createRoomObject({
        hostProfile,
        isPrivate: false,
        mapPreset: opponentEntry.preferredMap || preferredMap,
        matchDurationSec: 900
      });

      const p1Color = room.players[0].factionColor;
      let p2Color = joinProfile.preferredColorHex || '#C62828';
      if (p2Color === p1Color) p2Color = p1Color === '#C62828' ? '#1E88E5' : '#C62828';

      room.players.push({
        slot: 2,
        playerId: joinProfile.playerId,
        displayName: joinProfile.displayName,
        elo: joinProfile.elo,
        wins: joinProfile.wins,
        losses: joinProfile.losses,
        factionColor: p2Color,
        kingdomTitle: `${joinProfile.displayName}'s Citadel`,
        ready: false,
        connected: true,
        rematchAccepted: false
      });
      this.roomCodeByPlayerId.set(joinProfile.playerId, room.roomCode);

      oppConn.sendJson({ type: 'ROOM_JOINED', v: PROTOCOL_VERSION, room: this._roomWire(room) });
      conn.sendJson({ type: 'ROOM_JOINED', v: PROTOCOL_VERSION, room: this._roomWire(room) });
      return;
    }

    this.quickMatchQueue.push({
      playerId: conn.playerId,
      preferredMap,
      enqueuedAtMs: Date.now()
    });
    conn.sendJson({
      type: 'QUEUE_JOINED',
      v: PROTOCOL_VERSION,
      position: this.quickMatchQueue.length
    });
  }

  _removeFromQueue(playerId) {
    this.quickMatchQueue = this.quickMatchQueue.filter((e) => e.playerId !== playerId);
  }

  _handleLeaveRoom(conn) {
    const code = this.roomCodeByPlayerId.get(conn.playerId);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) {
      this.roomCodeByPlayerId.delete(conn.playerId);
      return;
    }
    if (room.status === 'IN_GAME' && room.sim) {
      const slot = room.sim.getSlotForPlayer(conn.playerId);
      if (slot) {
        room.sim.forfeitSlot(slot, 'PLAYER_LEFT');
        this._finalizeMatchIfNeeded(room);
        this._broadcastToRoom(room, room.sim.buildSnapshot());
      }
      this.roomCodeByPlayerId.delete(conn.playerId);
      conn.sendJson({ type: 'LEFT_ROOM', v: PROTOCOL_VERSION });
      return;
    }
    this._removePlayerFromLobby(room, conn.playerId);
    conn.sendJson({ type: 'LEFT_ROOM', v: PROTOCOL_VERSION });
  }

  _removePlayerFromLobby(room, playerId) {
    this.roomCodeByPlayerId.delete(playerId);
    room.players = room.players.filter((p) => p.playerId !== playerId);
    if (room.players.length === 0) {
      for (const t of room.disconnectTimers.values()) clearTimeout(t);
      room.disconnectTimers.clear();
      this.rooms.delete(room.roomCode);
      return;
    }
    room.players[0].slot = 1;
    room.players[0].ready = false;
    if (room.hostPlayerId === playerId) {
      room.hostPlayerId = room.players[0].playerId;
    }
    if (room.status === 'FINISHED') {
      room.status = 'LOBBY';
      room.sim = null;
      room.outcomeRecorded = false;
    }
    this._broadcastRoomState(room);
  }

  _handleUpdateLobby(conn, msg) {
    const room = this._getPlayerRoom(conn.playerId);
    if (!room || room.status !== 'LOBBY') return;
    const player = room.players.find((p) => p.playerId === conn.playerId);
    if (!player) return;

    if (room.hostPlayerId === conn.playerId) {
      if (hasOwn(MAP_PRESETS, msg.mapPreset)) {
        room.mapPreset = msg.mapPreset;
        for (const p of room.players) p.ready = false;
      }
      if (msg.matchDurationSec != null) {
        const rawDur = Number(msg.matchDurationSec);
        if (Number.isFinite(rawDur)) {
          room.matchDurationSec = Math.max(120, Math.min(3600, Math.trunc(rawDur)));
          for (const p of room.players) p.ready = false;
        }
      }
    }

    if (msg.factionColor) {
      player.factionColor = sanitizeColorHex(msg.factionColor, player.factionColor);
    }
    if (msg.kingdomTitle) {
      player.kingdomTitle = sanitizeDisplayName(msg.kingdomTitle);
    }
    this._broadcastRoomState(room);
  }

  _handleSetReady(conn, msg) {
    const room = this._getPlayerRoom(conn.playerId);
    if (!room || room.status !== 'LOBBY') return;
    const player = room.players.find((p) => p.playerId === conn.playerId);
    if (!player) return;
    player.ready = Boolean(msg.ready);
    this._broadcastRoomState(room);
  }

  _handleStartMatch(conn) {
    const room = this._getPlayerRoom(conn.playerId);
    if (!room) {
      conn.sendJson({ type: 'ERROR', code: 'NO_ROOM', message: 'Not in a room.' });
      return;
    }
    if (room.hostPlayerId !== conn.playerId) {
      conn.sendJson({ type: 'ERROR', code: 'NOT_HOST', message: 'Only room host can start the battle.' });
      return;
    }
    if (room.status !== 'LOBBY') {
      conn.sendJson({ type: 'ERROR', code: 'ALREADY_STARTED', message: 'Match already started.' });
      return;
    }
    if (room.players.length < 2) {
      conn.sendJson({ type: 'ERROR', code: 'NEED_TWO_PLAYERS', message: 'Waiting for opponent to join.' });
      return;
    }
    if (!room.players.every((p) => p.ready && p.connected)) {
      conn.sendJson({ type: 'ERROR', code: 'PLAYERS_NOT_READY', message: 'Both players must be ready.' });
      return;
    }

    this._launchMatch(room);
  }

  _launchMatch(room) {
    room.status = 'IN_GAME';
    room.outcomeRecorded = false;
    for (const p of room.players) p.rematchAccepted = false;

    room.sim = new MatchSimulation({
      roomCode: room.roomCode,
      mapPreset: room.mapPreset,
      maxDurationSec: room.matchDurationSec,
      players: room.players.map((p) => ({
        slot: p.slot,
        playerId: p.playerId,
        displayName: p.displayName,
        factionColor: p.factionColor,
        kingdomTitle: p.kingdomTitle
      }))
    });

    this._broadcastRoomState(room);
    for (const p of room.players) {
      const pConn = this.connectionsByPlayerId.get(p.playerId);
      if (pConn) {
        pConn.sendJson({
          type: 'MATCH_STARTED',
          v: PROTOCOL_VERSION,
          matchId: room.sim.matchId,
          roomCode: room.roomCode,
          yourSlot: p.slot
        });
      }
    }
    this._broadcastToRoom(room, room.sim.buildSnapshot());
  }

  _handleReconnect(conn, msg) {
    const code = String(msg.roomCode || this.roomCodeByPlayerId.get(conn.playerId) || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room || !room.sim) {
      conn.sendJson({ type: 'ERROR', code: 'RECONNECT_UNAVAILABLE', message: 'Match no longer active.' });
      return;
    }
    const player = room.players.find((p) => p.playerId === conn.playerId);
    if (!player) {
      conn.sendJson({ type: 'ERROR', code: 'NOT_IN_MATCH', message: 'You are not a participant of that match.' });
      return;
    }

    if (room.disconnectTimers.has(conn.playerId)) {
      clearTimeout(room.disconnectTimers.get(conn.playerId));
      room.disconnectTimers.delete(conn.playerId);
    }

    player.connected = true;
    const slot = room.sim.getSlotForPlayer(conn.playerId);
    if (slot && room.sim.playerStates[slot]) {
      room.sim.playerStates[slot].connected = true;
      room.sim.playerStates[slot].disconnectedAtMs = null;
    }
    this.roomCodeByPlayerId.set(conn.playerId, room.roomCode);

    conn.sendJson({
      type: 'RECONNECT_OK',
      v: PROTOCOL_VERSION,
      matchId: room.sim.matchId,
      roomCode: room.roomCode,
      yourSlot: slot
    });
    conn.sendJson(room.sim.buildSnapshot());

    this._broadcastToRoom(room, {
      type: 'OPPONENT_RECONNECTED',
      v: PROTOCOL_VERSION,
      playerId: conn.playerId,
      slot
    }, conn.playerId);
  }

  _handleRematchVote(conn, msg) {
    const room = this._getPlayerRoom(conn.playerId);
    if (!room || room.status !== 'FINISHED') return;
    const player = room.players.find((p) => p.playerId === conn.playerId);
    if (!player) return;
    player.rematchAccepted = msg.accept !== false;
    this._broadcastRoomState(room);

    if (room.players.length === 2 && room.players.every((p) => p.rematchAccepted && p.connected)) {
      this._launchMatch(room);
    }
  }

  _handleGameCommand(conn, msg) {
    const room = this._getPlayerRoom(conn.playerId);
    if (!room || room.status !== 'IN_GAME' || !room.sim) {
      conn.sendJson({ type: 'ERROR', code: 'NO_ACTIVE_MATCH', message: 'Not in an active match.' });
      return;
    }
    const res = room.sim.applyCommand(conn.playerId, msg);
    if (!res.ok) {
      conn.sendJson({
        type: 'COMMAND_REJECTED',
        v: PROTOCOL_VERSION,
        cmdId: msg.cmdId || null,
        commandType: msg.type,
        code: res.code,
        message: res.message
      });
    } else if (msg.cmdId) {
      conn.sendJson({
        type: 'COMMAND_ACK',
        v: PROTOCOL_VERSION,
        cmdId: msg.cmdId,
        commandType: msg.type
      });
    }
  }

  _getPlayerRoom(playerId) {
    const code = this.roomCodeByPlayerId.get(playerId);
    return code ? this.rooms.get(code) || null : null;
  }

  _broadcastRoomState(room) {
    this._broadcastToRoom(room, {
      type: 'ROOM_STATE',
      v: PROTOCOL_VERSION,
      room: this._roomWire(room)
    });
  }

  _broadcastToRoom(room, payload, excludePlayerId = null) {
    const text = JSON.stringify(payload);
    for (const p of room.players) {
      if (excludePlayerId && p.playerId === excludePlayerId) continue;
      const conn = this.connectionsByPlayerId.get(p.playerId);
      if (conn && !conn.closed) {
        conn.sendText(text);
      }
    }
  }

  _finalizeMatchIfNeeded(room) {
    if (!room.sim || room.sim.status !== 'FINISHED') return;
    room.status = 'FINISHED';
    for (const t of room.disconnectTimers.values()) clearTimeout(t);
    room.disconnectTimers.clear();
    if (room.outcomeRecorded) return;
    room.outcomeRecorded = true;

    const p1 = room.sim.playerStates[1];
    const p2 = room.sim.playerStates[2];
    const winnerId =
      room.sim.winnerSlot === 1 ? p1.playerId : room.sim.winnerSlot === 2 ? p2.playerId : null;
    const loserId =
      room.sim.winnerSlot === 1 ? p2.playerId : room.sim.winnerSlot === 2 ? p1.playerId : null;

    this.authStore.recordMatchOutcome({
      matchId: room.sim.matchId,
      roomCode: room.roomCode,
      mapPreset: room.mapPreset,
      winnerPlayerId: winnerId,
      loserPlayerId: loserId,
      isDraw: room.sim.winnerSlot === null,
      reason: room.sim.endReason || 'FINISHED',
      durationSec: Math.round(room.sim.elapsedSec),
      player1Stats: {
        playerId: p1.playerId,
        displayName: p1.displayName,
        ...room.sim.statsBySlot[1]
      },
      player2Stats: {
        playerId: p2.playerId,
        displayName: p2.displayName,
        ...room.sim.statsBySlot[2]
      }
    });

    // Sync updated ELO/wins back onto room player entries & push updated profiles
    for (const rp of room.players) {
      const prof = this.authStore.getProfile(rp.playerId);
      if (prof) {
        rp.elo = prof.elo;
        rp.wins = prof.wins;
        rp.losses = prof.losses;
        const c = this.connectionsByPlayerId.get(rp.playerId);
        if (c && !c.closed) {
          c.sendJson({ type: 'PROFILE_UPDATED', v: PROTOCOL_VERSION, profile: prof });
        }
      }
    }
  }

  _stepAllMatches() {
    for (const room of this.rooms.values()) {
      if (room.status !== 'IN_GAME' || !room.sim) continue;
      room.sim.step(this.matchTickMs, this.economyTickMs);

      if (room.sim.status === 'FINISHED') {
        this._finalizeMatchIfNeeded(room);
        this._broadcastToRoom(room, room.sim.buildSnapshot());
        this._broadcastRoomState(room);
      } else if (room.sim.serverTick % 25 === 0) {
        // Periodic full snapshot anchor every 2.5s to guarantee zero drift
        this._broadcastToRoom(room, room.sim.buildSnapshot());
      } else {
        this._broadcastToRoom(room, room.sim.buildDelta());
      }
    }
  }

  _cleanupExpiredRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      if (room.status === 'LOBBY' && now > room.expiresAtMs) {
        this._broadcastToRoom(room, {
          type: 'ERROR',
          code: 'ROOM_EXPIRED',
          message: 'Lobby expired due to inactivity.'
        });
        for (const p of room.players) {
          this.roomCodeByPlayerId.delete(p.playerId);
        }
        this.rooms.delete(code);
      } else if (room.status === 'FINISHED' && now - room.expiresAtMs > 1800000) {
        for (const p of room.players) {
          this.roomCodeByPlayerId.delete(p.playerId);
        }
        this.rooms.delete(code);
      }
    }
  }
}

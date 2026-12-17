import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_ELO = 1000;
const ALLOWED_FACTION_COLORS = new Set([
  '#D4AF37', // Royal Gold
  '#2E7D32', // Emerald Oasis
  '#1E88E5', // Sapphire Nile
  '#C62828', // Crimson Crescent
  '#7B1FA2', // Imperial Tyrian
  '#E65100', // Desert Amber
  '#00838F'  // Red Sea Teal
]);

export function sanitizeDisplayName(raw) {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : `Commander_${crypto.randomInt(1000, 9999)}`;
}

export function sanitizeColorHex(raw, fallback = '#D4AF37') {
  const upper = String(raw || '').trim().toUpperCase();
  return ALLOWED_FACTION_COLORS.has(upper) ? upper : fallback;
}

export class AuthAndStatsStore {
  constructor({ dataDir = '', sessionSecret = '' } = {}) {
    this.dataDir = dataDir ? path.resolve(dataDir) : '';
    this.secret = sessionSecret && sessionSecret.length >= 16
      ? sessionSecret
      : crypto.randomBytes(32).toString('hex');
    this.profiles = new Map();
    this.matches = [];
    this._loaded = false;
    this._load();
  }

  _load() {
    if (this._loaded || !this.dataDir) return;
    this._loaded = true;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const profilesPath = path.join(this.dataDir, 'profiles.json');
      const matchesPath = path.join(this.dataDir, 'matches.json');
      if (fs.existsSync(profilesPath)) {
        const parsed = JSON.parse(fs.readFileSync(profilesPath, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const p of parsed) {
            if (p?.playerId) this.profiles.set(p.playerId, p);
          }
        }
      }
      if (fs.existsSync(matchesPath)) {
        const parsed = JSON.parse(fs.readFileSync(matchesPath, 'utf8'));
        if (Array.isArray(parsed)) {
          this.matches = parsed.slice(-500);
        }
      }
    } catch {
      // Fall back cleanly if files cannot be read
    }
  }

  _persist() {
    if (!this.dataDir) return;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const profilesTmp = path.join(this.dataDir, 'profiles.json.tmp');
      const profilesFinal = path.join(this.dataDir, 'profiles.json');
      fs.writeFileSync(
        profilesTmp,
        JSON.stringify(Array.from(this.profiles.values()), null, 2),
        'utf8'
      );
      fs.renameSync(profilesTmp, profilesFinal);

      const matchesTmp = path.join(this.dataDir, 'matches.json.tmp');
      const matchesFinal = path.join(this.dataDir, 'matches.json');
      fs.writeFileSync(
        matchesTmp,
        JSON.stringify(this.matches.slice(-500), null, 2),
        'utf8'
      );
      fs.renameSync(matchesTmp, matchesFinal);
    } catch {
      // Non-fatal persistence error in read-only environments
    }
  }

  signToken(playerId) {
    const payloadObj = {
      pid: playerId,
      iat: Date.now()
    };
    const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.secret)
      .update(payload)
      .digest('base64url');
    return `v1.${payload}.${sig}`;
  }

  verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'v1') return null;
    const [, payload, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.secret)
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      return parsed?.pid || null;
    } catch {
      return null;
    }
  }

  authenticate({ playerId, token, displayName, preferredColorHex }) {
    const cleanName = sanitizeDisplayName(displayName);
    const cleanColor = sanitizeColorHex(preferredColorHex, '#D4AF37');

    // Verify existing signed session if provided
    if (token) {
      const verifiedPid = this.verifyToken(token);
      if (verifiedPid && (!playerId || verifiedPid === playerId)) {
        let existing = this.profiles.get(verifiedPid);
        if (!existing) {
          existing = this._createProfile(verifiedPid, cleanName, cleanColor);
        } else {
          existing.displayName = cleanName;
          existing.preferredColorHex = cleanColor;
          existing.lastSeenAt = Date.now();
        }
        this.profiles.set(verifiedPid, existing);
        this._persist();
        return {
          profile: existing,
          token: this.signToken(verifiedPid)
        };
      }
    }

    // Issue fresh cryptographically random playerId & signed session token
    const newId = `plr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const profile = this._createProfile(newId, cleanName, cleanColor);
    this.profiles.set(newId, profile);
    this._persist();
    return {
      profile,
      token: this.signToken(newId)
    };
  }

  _createProfile(playerId, displayName, preferredColorHex) {
    return {
      playerId,
      displayName,
      preferredColorHex,
      wins: 0,
      losses: 0,
      draws: 0,
      elo: DEFAULT_ELO,
      matchesPlayed: 0,
      createdAt: Date.now(),
      lastSeenAt: Date.now()
    };
  }

  getProfile(playerId) {
    return this.profiles.get(playerId) || null;
  }

  recordMatchOutcome({
    matchId,
    roomCode,
    mapPreset,
    winnerPlayerId,
    loserPlayerId,
    isDraw = false,
    reason,
    durationSec,
    player1Stats,
    player2Stats
  }) {
    const p1 = this.profiles.get(player1Stats.playerId);
    const p2 = this.profiles.get(player2Stats.playerId);
    if (p1 && p2) {
      p1.matchesPlayed += 1;
      p2.matchesPlayed += 1;
      if (isDraw) {
        p1.draws += 1;
        p2.draws += 1;
      } else {
        const expected1 = 1 / (1 + Math.pow(10, (p2.elo - p1.elo) / 400));
        const score1 = winnerPlayerId === p1.playerId ? 1 : 0;
        const delta = Math.round(32 * (score1 - expected1));
        p1.elo = Math.max(400, p1.elo + delta);
        p2.elo = Math.max(400, p2.elo - delta);
        if (winnerPlayerId === p1.playerId) {
          p1.wins += 1;
          p2.losses += 1;
        } else if (winnerPlayerId === p2.playerId) {
          p2.wins += 1;
          p1.losses += 1;
        }
      }
    }

    this.matches.push({
      matchId,
      roomCode,
      mapPreset,
      winnerPlayerId: winnerPlayerId || null,
      loserPlayerId: loserPlayerId || null,
      isDraw,
      reason,
      durationSec,
      player1Stats,
      player2Stats,
      endedAt: Date.now()
    });
    if (this.matches.length > 500) {
      this.matches = this.matches.slice(-500);
    }
    this._persist();
  }

  getRecentMatches(playerId, limit = 20) {
    return this.matches
      .filter((m) => m.player1Stats.playerId === playerId || m.player2Stats.playerId === playerId)
      .slice(-limit)
      .reverse();
  }
}

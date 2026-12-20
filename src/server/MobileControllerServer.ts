import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import type { Express, Request, Response } from 'express';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';

interface PairingSession {
  sessionId: string;
  authToken: string;
  hostSecret: string;
  createdAt: number;
  expiresAt: number;
  hostSocket: WebSocket | null;
  mobileSocket: WebSocket | null;
  mobilePaired: boolean;
  lastMobilePacketAt: number;
  lastRateLimitAt: number;
}

const PAIRING_TTL_MS = 5 * 60 * 1000; // 5 minutes to scan & pair
const MOBILE_HEARTBEAT_TIMEOUT_MS = 3500;
const MAX_PAYLOAD_BYTES = 1024;
const MIN_PACKET_INTERVAL_MS = 10; // ~100 Hz cap

function safeTokenEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getLocalLanIpv4(): string | null {
  const nets = os.networkInterfaces();
  const candidates: string[] = [];
  for (const name of Object.keys(nets)) {
    const entries = nets[name];
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push(net.address);
      }
    }
  }
  // Prefer typical Wi-Fi / LAN subnets (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  const privateLan = candidates.find(
    (ip) =>
      ip.startsWith('192.168.') ||
      ip.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)
  );
  return privateLan ?? candidates[0] ?? null;
}

function clamp01(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function clampNeg1To1(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-1, Math.min(1, n));
}

export class MobileControllerServer {
  private sessions = new Map<string, PairingSession>();
  private wss: WebSocketServer;
  private cleanupTimer: NodeJS.Timeout;

  constructor(app: Express, httpServer: http.Server, port: number) {
    this.registerHttpRoutes(app, port);

    this.wss = new WebSocketServer({
      server: httpServer,
      path: '/ws/mobile-controller',
      maxPayload: MAX_PAYLOAD_BYTES,
    });

    this.wss.on('connection', (ws) => this.handleConnection(ws));

    this.cleanupTimer = setInterval(() => this.sweepSessions(), 1000);
  }

  private registerHttpRoutes(app: Express, port: number): void {
    app.post('/api/controller/session', async (req: Request, res: Response) => {
      try {
        const sessionId = crypto.randomUUID();
        const authToken = crypto.randomBytes(24).toString('hex');
        const hostSecret = crypto.randomBytes(24).toString('hex');
        const now = Date.now();
        const expiresAt = now + PAIRING_TTL_MS;

        this.sessions.set(sessionId, {
          sessionId,
          authToken,
          hostSecret,
          createdAt: now,
          expiresAt,
          hostSocket: null,
          mobileSocket: null,
          mobilePaired: false,
          lastMobilePacketAt: 0,
          lastRateLimitAt: 0,
        });

        const forwardedHost = req.get('x-forwarded-host');
        const hostHeader = forwardedHost || req.get('host') || `localhost:${port}`;
        const protoHeader = req.get('x-forwarded-proto') || req.protocol || 'http';

        const lanIp = getLocalLanIpv4();
        const isLocalhost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(hostHeader);

        const lanUrl = lanIp
          ? `http://${lanIp}:${port}/controller?s=${encodeURIComponent(sessionId)}&t=${encodeURIComponent(authToken)}`
          : null;

        // On local PC via localhost, point QR to the LAN IP so the phone on Wi-Fi can reach it;
        // on hosted/proxy domains, use the public HTTPS origin.
        const connectUrl =
          isLocalhost && lanUrl
            ? lanUrl
            : `${protoHeader}://${hostHeader}/controller?s=${encodeURIComponent(sessionId)}&t=${encodeURIComponent(authToken)}`;

        const qrDataUrl = await QRCode.toDataURL(connectUrl, {
          width: 280,
          margin: 2,
          color: {
            dark: '#00ff9d',
            light: '#07090f',
          },
        });

        res.json({
          sessionId,
          hostSecret,
          connectUrl,
          lanUrl,
          qrDataUrl,
          expiresAt,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to create session',
        });
      }
    });

    app.get('/api/controller/session/validate', (req: Request, res: Response) => {
      const sessionId = typeof req.query.s === 'string' ? req.query.s : '';
      const token = typeof req.query.t === 'string' ? req.query.t : '';
      const session = this.sessions.get(sessionId);

      if (!session) {
        res.json({ valid: false, reason: 'not_found' });
        return;
      }
      if (!safeTokenEqual(session.authToken, token)) {
        res.json({ valid: false, reason: 'invalid_token' });
        return;
      }
      if (!session.mobilePaired && Date.now() > session.expiresAt) {
        res.json({ valid: false, reason: 'expired' });
        return;
      }
      if (session.mobilePaired && session.mobileSocket?.readyState === WebSocket.OPEN) {
        res.json({ valid: false, reason: 'session_locked' });
        return;
      }

      res.json({ valid: true });
    });

    app.post('/api/controller/session/close', (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
      const hostSecret = typeof body.hostSecret === 'string' ? body.hostSecret : '';
      const session = this.sessions.get(sessionId);

      if (!session || !safeTokenEqual(session.hostSecret, hostSecret)) {
        res.status(403).json({ closed: false });
        return;
      }

      this.terminateSession(sessionId, 'session_closed');
      res.json({ closed: true });
    });
  }

  private handleConnection(ws: WebSocket): void {
    let role: 'host' | 'mobile' | null = null;
    let boundSessionId: string | null = null;

    const authTimeout = setTimeout(() => {
      if (!role) {
        ws.close(4001, 'Auth timeout');
      }
    }, 6000);

    ws.on('message', (raw) => {
      try {
        const text = raw.toString('utf8');
        if (text.length > MAX_PAYLOAD_BYTES) return;
        const msg = JSON.parse(text) as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        // 1. Host PC Authentication
        if (!role && type === 'host_auth') {
          const sid = typeof msg.sessionId === 'string' ? msg.sessionId : '';
          const secret = typeof msg.hostSecret === 'string' ? msg.hostSecret : '';
          const session = this.sessions.get(sid);

          if (!session || !safeTokenEqual(session.hostSecret, secret)) {
            ws.send(JSON.stringify({ type: 'auth_error', reason: 'invalid_host' }));
            ws.close(4003, 'Unauthorized host');
            return;
          }

          clearTimeout(authTimeout);
          role = 'host';
          boundSessionId = sid;
          session.hostSocket = ws;
          ws.send(JSON.stringify({ type: 'host_ready', sessionId: sid }));
          return;
        }

        // 2. Mobile Client Authentication
        if (!role && type === 'mobile_auth') {
          const sid = typeof msg.sessionId === 'string' ? msg.sessionId : '';
          const token = typeof msg.authToken === 'string' ? msg.authToken : '';
          const session = this.sessions.get(sid);

          if (!session || !safeTokenEqual(session.authToken, token)) {
            ws.send(JSON.stringify({ type: 'pair_rejected', reason: 'invalid_token' }));
            ws.close(4003, 'Invalid token');
            return;
          }

          if (!session.mobilePaired && Date.now() > session.expiresAt) {
            ws.send(JSON.stringify({ type: 'pair_rejected', reason: 'expired' }));
            ws.close(4004, 'QR expired');
            return;
          }

          // Strict single-device lock: reject unauthorized second phone while active
          if (session.mobilePaired && session.mobileSocket?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'pair_rejected', reason: 'session_locked' }));
            ws.close(4005, 'Session locked');
            return;
          }

          clearTimeout(authTimeout);
          role = 'mobile';
          boundSessionId = sid;
          session.mobileSocket = ws;
          session.mobilePaired = true;
          session.lastMobilePacketAt = Date.now();

          const mode = msg.mode === 'touch' ? 'touch' : 'motion';
          const rawLabel = typeof msg.deviceLabel === 'string' ? msg.deviceLabel.slice(0, 40) : 'Móvil';

          ws.send(JSON.stringify({ type: 'pair_accepted', sessionId: sid }));
          if (session.hostSocket?.readyState === WebSocket.OPEN) {
            session.hostSocket.send(
              JSON.stringify({
                type: 'mobile_paired',
                deviceLabel: rawLabel,
                mode,
              })
            );
          }
          return;
        }

        if (!role || !boundSessionId) return;
        const session = this.sessions.get(boundSessionId);
        if (!session) {
          ws.close(4004, 'Session ended');
          return;
        }

        // Host commands -> Mobile
        if (role === 'host') {
          if (type === 'host_close_session') {
            this.terminateSession(boundSessionId, 'session_closed');
          } else if (type === 'host_set_mode' && session.mobileSocket?.readyState === WebSocket.OPEN) {
            const mode = msg.mode === 'touch' ? 'touch' : 'motion';
            session.mobileSocket.send(JSON.stringify({ type: 'host_set_mode', mode }));
          }
          return;
        }

        // Mobile commands -> Host (validated & rate-limited)
        if (role === 'mobile') {
          const now = Date.now();
          session.lastMobilePacketAt = now;

          if (type === 'mobile_input') {
            if (now - session.lastRateLimitAt < MIN_PACKET_INTERVAL_MS) {
              return; // Drop excess frequency packets safely
            }
            session.lastRateLimitAt = now;

            if (session.hostSocket?.readyState === WebSocket.OPEN) {
              session.hostSocket.send(
                JSON.stringify({
                  type: 'mobile_input',
                  throttle: clamp01(msg.throttle),
                  brake: clamp01(msg.brake),
                  steer: clampNeg1To1(msg.steer),
                  drift: Boolean(msg.drift),
                  handbrake: Boolean(msg.handbrake),
                })
              );
            }
          } else if (type === 'mobile_ping') {
            ws.send(JSON.stringify({ type: 'mobile_pong', t: now }));
          } else if (type === 'mobile_mode') {
            const mode = msg.mode === 'touch' ? 'touch' : 'motion';
            if (session.hostSocket?.readyState === WebSocket.OPEN) {
              session.hostSocket.send(JSON.stringify({ type: 'mobile_mode', mode }));
            }
          } else if (type === 'mobile_action') {
            const allowed = new Set(['pause', 'camera', 'reality', 'reset']);
            if (typeof msg.action === 'string' && allowed.has(msg.action)) {
              if (session.hostSocket?.readyState === WebSocket.OPEN) {
                session.hostSocket.send(
                  JSON.stringify({ type: 'mobile_action', action: msg.action })
                );
              }
            }
          } else if (type === 'mobile_disconnect') {
            ws.close(1000, 'User disconnected');
          }
        }
      } catch {
        // Ignore malformed JSON frames
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (!boundSessionId) return;
      const session = this.sessions.get(boundSessionId);
      if (!session) return;

      if (role === 'mobile' && session.mobileSocket === ws) {
        session.mobileSocket = null;
        session.mobilePaired = false;
        if (session.hostSocket?.readyState === WebSocket.OPEN) {
          session.hostSocket.send(JSON.stringify({ type: 'mobile_disconnected' }));
        }
      } else if (role === 'host' && session.hostSocket === ws) {
        this.terminateSession(boundSessionId, 'host_disconnected');
      }
    });
  }

  private terminateSession(sessionId: string, reason: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    if (session.mobileSocket?.readyState === WebSocket.OPEN) {
      session.mobileSocket.send(JSON.stringify({ type: 'session_ended', reason }));
      session.mobileSocket.close(1000, reason);
    }
    if (session.hostSocket?.readyState === WebSocket.OPEN) {
      session.hostSocket.send(JSON.stringify({ type: 'session_expired', reason }));
      session.hostSocket.close(1000, reason);
    }
    this.sessions.delete(sessionId);
  }

  private sweepSessions(): void {
    const now = Date.now();
    for (const [id, s] of this.sessions.entries()) {
      // Unpaired QR expiry
      if (!s.mobilePaired && now > s.expiresAt) {
        if (s.hostSocket?.readyState === WebSocket.OPEN) {
          s.hostSocket.send(JSON.stringify({ type: 'session_expired', reason: 'qr_expired' }));
        }
        this.sessions.delete(id);
        continue;
      }

      // Paired mobile heartbeat watchdog -> forces safe state on PC if phone drops silently
      if (
        s.mobilePaired &&
        s.lastMobilePacketAt > 0 &&
        now - s.lastMobilePacketAt > MOBILE_HEARTBEAT_TIMEOUT_MS
      ) {
        s.mobilePaired = false;
        try {
          s.mobileSocket?.close(4008, 'Heartbeat timeout');
        } catch {
          // ignore
        }
        s.mobileSocket = null;
        if (s.hostSocket?.readyState === WebSocket.OPEN) {
          s.hostSocket.send(JSON.stringify({ type: 'mobile_disconnected' }));
        }
      }
    }
  }

  public dispose(): void {
    clearInterval(this.cleanupTimer);
    for (const id of this.sessions.keys()) {
      this.terminateSession(id, 'server_shutdown');
    }
    this.wss.close();
  }
}

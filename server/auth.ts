import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface AuthConfigRow {
  admin_hash: string | null;
  admin_salt: string | null;
  mt5_bridge_token: string;
  claimed_at: string | null;
}

function getAuthRow(): AuthConfigRow {
  return db.prepare('SELECT admin_hash, admin_salt, mt5_bridge_token, claimed_at FROM auth_config WHERE id = 1').get() as AuthConfigRow;
}

function getEnvPasscode(): string {
  const raw = (process.env.MT5_OPERATOR_PASSCODE || '').trim();
  const lower = raw.toLowerCase();
  if (
    !raw ||
    raw === '""' ||
    raw === "''" ||
    raw.startsWith('MY_') ||
    lower === 'undefined' ||
    lower === 'null' ||
    lower === 'none' ||
    lower.includes('placeholder') ||
    lower.includes('changeme')
  ) {
    return '';
  }
  return raw;
}

export function isAuthConfigured(): { configured: boolean; usesEnvPasscode: boolean } {
  const envPass = getEnvPasscode();
  if (envPass.length > 0) {
    return { configured: true, usesEnvPasscode: true };
  }
  const row = getAuthRow();
  return { configured: Boolean(row.admin_hash && row.admin_salt), usesEnvPasscode: false };
}

export function claimFirstRunPasscode(passcode: string): { ok: boolean; error?: string } {
  const envPass = getEnvPasscode();
  if (envPass.length > 0) {
    return { ok: false, error: 'A senha de acesso já é gerenciada por variável de ambiente no servidor.' };
  }
  if (!passcode || passcode.length < 6) {
    return { ok: false, error: 'A senha deve possuir no mínimo 6 caracteres.' };
  }
  const row = getAuthRow();
  if (row.admin_hash) {
    return { ok: false, error: 'A conta de operador já foi configurada anteriormente.' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  const result = db
    .prepare(
      'UPDATE auth_config SET admin_hash = ?, admin_salt = ?, claimed_at = ? WHERE id = 1 AND admin_hash IS NULL'
    )
    .run(hash, salt, new Date().toISOString());

  if (result.changes === 0) {
    return { ok: false, error: 'Configuração inicial já concluída.' };
  }
  return { ok: true };
}

export function verifyOperatorPasscode(passcode: string): boolean {
  const envPass = getEnvPasscode();
  if (envPass.length > 0) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPass);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const row = getAuthRow();
  if (!row.admin_hash || !row.admin_salt) {
    return false;
  }
  const derived = crypto.scryptSync(passcode, row.admin_salt, 64);
  const stored = Buffer.from(row.admin_hash, 'hex');
  return derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
}

export function issueSessionToken(): string {
  const payload = JSON.stringify({
    sub: 'operator',
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  });
  const encoded = Buffer.from(payload).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token || !token.includes('.')) return false;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as { exp?: number };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function requireOperatorAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!verifySessionToken(token)) {
    res.status(401).json({ error: 'Sessão não autenticada ou expirada.' });
    return;
  }
  next();
}

export function getBridgeToken(): string {
  return getAuthRow().mt5_bridge_token;
}

export function rotateBridgeToken(): string {
  const nextToken = `mt5_${crypto.randomBytes(24).toString('hex')}`;
  db.prepare('UPDATE auth_config SET mt5_bridge_token = ? WHERE id = 1').run(nextToken);
  return nextToken;
}

export function verifyMt5BridgeToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const stored = getBridgeToken();
  const a = Buffer.from(token.trim());
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function requireMt5BridgeAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerToken = typeof req.headers['x-mt5-token'] === 'string' ? req.headers['x-mt5-token'] : '';
  if (!verifyMt5BridgeToken(bearer || headerToken)) {
    res.status(401).json({ error: 'Token de ponte MT5 inválido ou ausente.' });
    return;
  }
  next();
}

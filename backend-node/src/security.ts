import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import type { Context } from 'hono';
import { config } from './config.js';
import { HttpError, isStaffRole, type UserRole, type VerifiedPrincipal } from './types.js';

const encoder = new TextEncoder();

function getJwtKey(): Uint8Array {
  const key = encoder.encode(config.jwtSecret);
  if (key.byteLength < 32) {
    throw new Error('JWT_SECRET must be at least 32 bytes long');
  }
  return key;
}

function getSigningAlg(): 'HS256' | 'HS384' | 'HS512' {
  const len = encoder.encode(config.jwtSecret).byteLength;
  if (len >= 64) return 'HS512';
  if (len >= 48) return 'HS384';
  return 'HS256';
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  // Spring Security stores $2a$/$2b$ hashes; bcryptjs supports both seamlessly
  return bcrypt.compare(plain, hash);
}

export async function createAccessToken(user: {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    email: user.email,
    name: user.displayName,
    role: user.role,
  })
    .setProtectedHeader({ alg: getSigningAlg() })
    .setSubject(user.id)
    .setIssuedAt(now)
    .setExpirationTime(now + config.jwtExpirationSeconds)
    .sign(getJwtKey());
}

export async function verifyAccessToken(token: string): Promise<VerifiedPrincipal | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey(), {
      algorithms: ['HS256', 'HS384', 'HS512'],
    });
    const userId = typeof payload.sub === 'string' ? payload.sub : '';
    if (!userId) return null;
    const roleRaw = typeof payload.role === 'string' ? payload.role : 'CUSTOMER';
    const role: UserRole = roleRaw === 'ADMIN' || roleRaw === 'MECHANIC' ? roleRaw : 'CUSTOMER';
    return {
      userId,
      email: typeof payload.email === 'string' ? payload.email : '',
      displayName: typeof payload.name === 'string' ? payload.name : '',
      role,
    };
  } catch {
    return null;
  }
}

export function constantTimeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function extractBearerToken(c: Context): string | null {
  const authHeader = c.req.header('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function getPrincipalOptional(c: Context): VerifiedPrincipal | null {
  return (c.get('principal' as never) as VerifiedPrincipal | undefined) ?? null;
}

export function requirePrincipal(c: Context): VerifiedPrincipal {
  const principal = getPrincipalOptional(c);
  if (!principal) throw new HttpError(401, 'Authentication required.');
  return principal;
}

export function requireStaff(c: Context): VerifiedPrincipal {
  const principal = requirePrincipal(c);
  if (!isStaffRole(principal.role)) throw new HttpError(403, 'Shop staff access required.');
  return principal;
}

export function requireAdmin(c: Context): VerifiedPrincipal {
  const principal = requirePrincipal(c);
  if (principal.role !== 'ADMIN') throw new HttpError(403, 'Owner/Admin access required.');
  return principal;
}

export function isAdminContext(c: Context): boolean {
  const p = getPrincipalOptional(c);
  return p !== null && p.role === 'ADMIN';
}

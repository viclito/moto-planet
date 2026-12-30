export type UserRole = 'CUSTOMER' | 'MECHANIC' | 'ADMIN';
export type JobStatus =
  | 'RECEIVED'
  | 'PENDING'
  | 'DIAGNOSING'
  | 'WAITING_PARTS'
  | 'IN_PROGRESS'
  | 'READY'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'CANCELLED';
export type JobType =
  | 'QUICK_SERVICE'
  | 'GENERAL_SERVICE'
  | 'MAJOR_REPAIR'
  | 'ACCIDENT_REBUILD'
  | 'ELECTRICAL'
  | 'TYRE_BRAKE';
export type JobPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type PaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type PaymentMethod = 'CASH' | 'UPI' | 'CARD';
export type LineItemType = 'PART' | 'LABOR';

export const OWNER_MECHANIC_ID = '11111111-1111-1111-1111-111111111101';

export const JOB_STATUSES: readonly JobStatus[] = [
  'RECEIVED',
  'PENDING',
  'DIAGNOSING',
  'WAITING_PARTS',
  'IN_PROGRESS',
  'READY',
  'DELIVERED',
  'COMPLETED',
  'CANCELLED',
];

export const ACTIVE_WORK_STATUSES: readonly JobStatus[] = [
  'RECEIVED',
  'PENDING',
  'DIAGNOSING',
  'WAITING_PARTS',
  'IN_PROGRESS',
];

export function isStaffRole(role: UserRole): boolean {
  return role === 'MECHANIC' || role === 'ADMIN';
}

export function isInCustody(status: JobStatus): boolean {
  return status !== 'DELIVERED' && status !== 'COMPLETED' && status !== 'CANCELLED';
}

export function isDoneStatus(status: JobStatus): boolean {
  return status === 'DELIVERED' || status === 'COMPLETED';
}

export interface VerifiedPrincipal {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
}

export interface UserSummary {
  id: string;
  email: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  createdAt: string;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function toNum(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function toNullableNum(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return new Date(value).toISOString();
  return new Date().toISOString();
}

export function toNullableIso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value.trim().length === 0;
}

export function isValidUuid(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

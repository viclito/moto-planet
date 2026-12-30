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

export type PaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type LineItemType = 'PART' | 'LABOR';

export interface PublicTrackDto {
  jobCode: string;
  bikeLabel: string;
  title: string;
  jobType: JobType;
  status: JobStatus;
  receivedAt: string | null;
  promisedAt: string | null;
  deliveredAt: string | null;
  estimatedCost: number | null;
  discountAmount?: number;
  totalAmount: number;
  gstAmount: number;
  paymentStatus: PaymentStatus;
  timeline: { status: JobStatus; note: string | null; changedAt: string }[];
  items: { itemType: LineItemType; label: string; quantity: number; lineTotal: number }[];
  shopName: string;
  shopNameTamil: string;
  shopLocation: string;
  shopPhone: string;
  currencySymbol: string;
}

export interface PublicLiveStatusDto {
  bikesInShop: number;
  bikesInProgress: number;
  readyForPickup: number;
  status: 'AVAILABLE' | 'BUSY' | 'FULL';
}

export interface PublicShopDto {
  shopName: string;
  shopNameTamil: string;
  proprietorName: string;
  location: string;
  phoneWhatsapp: string;
  currencySymbol: string;
  countryCode: string;
  brands: string[];
  modelCount: number;
  mechanicCount: number;
  packages: {
    id: string;
    name: string;
    brand: string;
    description: string | null;
    totalPrice: number;
    itemCount: number;
    items: { label: string; itemType: LineItemType; quantity: number }[];
  }[];
  liveStatus?: PublicLiveStatusDto | null;
}

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? '';

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(apiUrl(path), { method: 'GET' });
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    try {
      const body = (await response.json()) as { message?: string; error?: string };
      if (body?.message) message = body.message;
      else if (body?.error) message = body.error;
    } catch {
      // ignore non-JSON
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export const fetchPublicShop = () => getJson<PublicShopDto>('/api/public/shop');
export const fetchPublicTrack = (token: string) =>
  getJson<PublicTrackDto>(`/api/public/track/${encodeURIComponent(token)}`);

export function extractTrackingToken(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/\/track\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) return urlMatch[1];
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function formatPhoneDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return phone;
}

export function toWhatsappDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

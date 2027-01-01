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
  kind?: 'JOB' | 'BOOKING';
  requestCode?: string | null;
  jobCode: string;
  bikeLabel: string;
  plateNumber?: string | null;
  title: string;
  complaints?: string | null;
  packageName?: string | null;
  jobType: JobType;
  bookingStatus?: 'NEW' | 'ACCEPTED' | 'ARRIVED' | 'DECLINED' | null;
  status: JobStatus | 'NEW' | 'ACCEPTED' | 'ARRIVED' | 'DECLINED';
  expectedArrivalAt?: string | null;
  arrivalSlot?: string | null;
  staffNote?: string | null;
  acceptedAt?: string | null;
  createdAt?: string | null;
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

export interface CreateBookingPayload {
  customerName: string;
  customerPhone: string;
  make: string;
  model: string;
  plateNumber?: string;
  complaints: string;
  packageId?: string | null;
  expectedArrivalAt: string;
  arrivalSlot: string;
  website?: string;
}

export interface CreateBookingResponse {
  requestCode: string;
  trackingToken: string;
  trackingUrl: string;
  status: 'NEW';
  expectedArrivalAt: string;
  arrivalSlot: string | null;
}

export interface PublicLiveStatusDto {
  bikesInShop: number;
  bikesInProgress: number;
  readyForPickup: number;
  status: 'AVAILABLE' | 'BUSY' | 'FULL';
}

export interface CustomerCheckDto {
  returningCustomer: boolean;
  matchedBy: 'PHONE' | 'PLATE' | 'BOTH' | null;
  visitCount: number;
  matchedBike: { make: string; model: string } | null;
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
  models?: { brand: string; modelName: string }[];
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

export async function submitPublicBooking(payload: CreateBookingPayload): Promise<CreateBookingResponse> {
  const response = await fetch(apiUrl('/api/public/requests'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    let message = `Could not submit booking (${response.status}).`;
    try {
      const body = (await response.json()) as { message?: string; error?: string };
      if (body?.message) message = body.message;
      else if (body?.error) message = body.error;
    } catch {
      // ignore non-JSON
    }
    throw new Error(message);
  }
  return (await response.json()) as CreateBookingResponse;
}

export async function checkCustomerByPhoneOrPlate(payload: {
  phone?: string;
  plateNumber?: string;
}): Promise<CustomerCheckDto> {
  const response = await fetch(apiUrl('/api/public/requests/check-customer'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    return { returningCustomer: false, matchedBy: null, visitCount: 0, matchedBike: null };
  }
  return (await response.json()) as CustomerCheckDto;
}

export function extractTrackingToken(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/\/track\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) return urlMatch[1];
  const shortMatch = trimmed.toUpperCase().match(/^(BK|MP)-?(\d{4,6})$/);
  if (shortMatch) return `${shortMatch[1]}-${shortMatch[2]}`;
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

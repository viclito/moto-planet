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

export interface UserSummary {
  id: string;
  email: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  createdAt: string;
}

export interface AuthSession {
  accessToken: string;
  user: UserSummary;
}

export interface LineItemDto {
  id: string;
  partItemId: string | null;
  itemType: LineItemType;
  label: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface ServiceJobDto {
  id: string;
  jobCode: string;
  trackingToken: string | null;
  trackingUrl: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  vehicleId: string | null;
  vehicleLabel: string | null;
  vehicleBrand: string | null;
  plateNumber: string | null;
  assignedMechanicName: string | null;
  title: string;
  description: string | null;
  status: JobStatus;
  jobType: JobType;
  priority: JobPriority;
  estimatedCost: number | null;
  discountAmount?: number;
  gstAmount: number;
  totalAmount: number;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paidAmount: number;
  receivedAt: string | null;
  promisedAt: string | null;
  deliveredAt: string | null;
  lastWhatsappSentAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: LineItemDto[];
}

export interface DailyBarDto {
  date: string;
  label: string;
  deliveredCount: number;
  collectedAmount: number;
}

export interface ShopSummaryDto {
  inCustody: number;
  waiting: number;
  inProgress: number;
  waitingParts: number;
  ready: number;
  overdue: number;
  deliveredInRange: number;
  collectedInRange: number;
  cashCollected: number;
  upiCollected: number;
  cardCollected: number;
  unpaidTotal: number;
  avgTurnaroundHours: number;
  dailyBars: DailyBarDto[];
}

export interface PartDto {
  id: string;
  bikeModelId: string | null;
  bikeModelName: string | null;
  brand: string;
  name: string;
  category: string;
  defaultPrice: number;
  updatedAt: string;
}

export interface BikeModelDto {
  id: string;
  brand: string;
  modelName: string;
}

export interface PackageItemDto {
  id: string;
  partItemId: string | null;
  itemType: LineItemType;
  label: string;
  unitPrice: number;
  quantity: number;
}

export interface PackageDto {
  id: string;
  name: string;
  brand: string;
  description: string | null;
  totalPrice: number;
  items: PackageItemDto[];
}

export interface AuditDto {
  id: string;
  partLabel: string;
  oldPrice: number;
  newPrice: number;
  updatedCatalog: boolean;
  changedByName: string;
  changedAt: string;
}

export interface ShopSettingsDto {
  shopName: string;
  shopNameTamil: string;
  proprietorName: string;
  location: string;
  phoneWhatsapp: string;
  currencySymbol: string;
  countryCode: string;
  gstEnabled: boolean;
  gstPercent: number;
  tamilWhatsapp: boolean;
  updatedAt: string;
}

export interface MechanicDto {
  id: string;
  name: string;
  specialty: string | null;
  email: string | null;
  accessRole: 'ADMIN' | 'MECHANIC';
}

export interface VehicleLookupDto {
  vehicleId: string;
  make: string;
  model: string;
  modelYear: number;
  plateNumber: string;
  mileageKm: number;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  recentJobs: { jobCode: string; title: string; status: JobStatus; totalAmount: number; createdAt: string }[];
}

export interface LookupResponse {
  vehicles: VehicleLookupDto[];
  customers: { customerId: string; name: string; phoneWhatsapp: string; bikes: string[]; totalVisits: number }[];
}

const SESSION_STORAGE_KEY = 'app_auth_session';
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? '';

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function loadSavedAuthSession(): AuthSession | null {
  try {
    const raw =
      window.localStorage.getItem(SESSION_STORAGE_KEY) ??
      window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.accessToken || !parsed?.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession, rememberMe: boolean): void {
  window.localStorage.removeItem(SESSION_STORAGE_KEY);
  window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  const serialized = JSON.stringify(session);
  if (rememberMe) window.localStorage.setItem(SESSION_STORAGE_KEY, serialized);
  else window.sessionStorage.setItem(SESSION_STORAGE_KEY, serialized);
}

export function clearAuthSession(): void {
  window.localStorage.removeItem(SESSION_STORAGE_KEY);
  window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
}

export async function readErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { message?: string; error?: string };
    if (data?.message) return data.message;
    if (data?.error) return data.error;
  } catch {
    // ignore non-JSON
  }
  return `Request failed (${response.status}).`;
}

async function requestJson<T>(path: string, init: RequestInit, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(apiUrl(path), { ...init, headers });
  if (!response.ok) throw new Error(await readErrorMessage(response));
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const loginWithPassword = (identifier: string, password: string) =>
  requestJson<AuthSession>('/api/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) });

export const registerWithPassword = (payload: { username: string; email: string; password: string; displayName?: string }) =>
  requestJson<AuthSession>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });

export const loginWithGoogleIdToken = (idToken: string) =>
  requestJson<AuthSession>('/api/auth/google/token', { method: 'POST', body: JSON.stringify({ idToken }) });

export const fetchCurrentUser = (token: string) => requestJson<UserSummary>('/api/auth/me', { method: 'GET' }, token);
export const deleteMyAccountApi = (token: string) => requestJson<void>('/api/auth/me', { method: 'DELETE' }, token);

// Workshop API
export const listJobs = (token: string) => requestJson<ServiceJobDto[]>('/api/jobs', { method: 'GET' }, token);
export const getShopSummary = (token: string, range: 'DAY' | 'WEEK' | 'MONTH') =>
  requestJson<ShopSummaryDto>(`/api/jobs/summary?range=${range}`, { method: 'GET' }, token);

export const intakeBike = (
  token: string,
  payload: {
    customerName: string;
    customerPhone: string;
    make: string;
    model: string;
    modelYear?: number;
    plateNumber: string;
    mileageKm?: number;
    bikeModelId?: string | null;
    title: string;
    description?: string | null;
    jobType: JobType;
    priority: JobPriority;
    assignedMechanicLabel?: string;
    promisedAt?: string | null;
    packageId?: string | null;
    estimatedCost?: number | null;
    initialParts?: { partItemId: string; quantity: number }[];
  }
) => requestJson<ServiceJobDto>('/api/jobs/intake', { method: 'POST', body: JSON.stringify(payload) }, token);

export const updateJobStatus = (
  token: string,
  id: string,
  status: JobStatus,
  note?: string,
  promisedAt?: string | null
) =>
  requestJson<ServiceJobDto>(
    `/api/jobs/${id}/status`,
    { method: 'PATCH', body: JSON.stringify({ status, note, promisedAt }) },
    token
  );

export const addJobLineItem = (
  token: string,
  jobId: string,
  payload: {
    partItemId?: string | null;
    itemType: LineItemType;
    label: string;
    unitPrice: number;
    quantity: number;
    updateCatalogRate: boolean;
  }
) => requestJson<ServiceJobDto>(`/api/jobs/${jobId}/items`, { method: 'POST', body: JSON.stringify(payload) }, token);

export const applyServicePackage = (token: string, jobId: string, packageId: string) =>
  requestJson<ServiceJobDto>(`/api/jobs/${jobId}/packages/${packageId}`, { method: 'POST' }, token);

export const removeJobLineItem = (token: string, jobId: string, itemId: string) =>
  requestJson<ServiceJobDto>(`/api/jobs/${jobId}/items/${itemId}`, { method: 'DELETE' }, token);

export const updateJobDiscount = (token: string, jobId: string, discountAmount: number) =>
  requestJson<ServiceJobDto>(
    `/api/jobs/${jobId}/discount`,
    { method: 'PATCH', body: JSON.stringify({ discountAmount }) },
    token
  );

export const updateJobPayment = (
  token: string,
  jobId: string,
  payload: { paymentStatus: PaymentStatus; paymentMethod?: PaymentMethod; paidAmount?: number }
) => requestJson<ServiceJobDto>(`/api/jobs/${jobId}/payment`, { method: 'PATCH', body: JSON.stringify(payload) }, token);

export const getWhatsappLink = (token: string, jobId: string) =>
  requestJson<{ url: string; message: string; trackingUrl: string }>(`/api/jobs/${jobId}/whatsapp-link`, { method: 'GET' }, token);

export const lookupCustomerOrPlate = (token: string, q: string) =>
  requestJson<LookupResponse>(`/api/customers/lookup?q=${encodeURIComponent(q)}`, { method: 'GET' }, token);

export const listParts = (token: string, brand = 'ALL', q = '') =>
  requestJson<PartDto[]>(`/api/catalog/parts?brand=${encodeURIComponent(brand)}&q=${encodeURIComponent(q)}`, { method: 'GET' }, token);

export const createPart = (
  token: string,
  payload: { brand: string; name: string; category: string; defaultPrice: number }
) => requestJson<PartDto>('/api/catalog/parts', { method: 'POST', body: JSON.stringify(payload) }, token);

export const updatePart = (
  token: string,
  id: string,
  payload: {
    bikeModelId?: string | null;
    clearBikeModel?: boolean;
    brand?: string;
    name?: string;
    category?: string;
    defaultPrice?: number;
  }
) => requestJson<PartDto>(`/api/catalog/parts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, token);

export const deletePart = (token: string, id: string) =>
  requestJson<void>(`/api/catalog/parts/${id}`, { method: 'DELETE' }, token);

export const updatePartPrice = (token: string, id: string, newPrice: number, jobId?: string) =>
  requestJson<PartDto>(`/api/catalog/parts/${id}/price`, { method: 'PATCH', body: JSON.stringify({ newPrice, jobId }) }, token);

export const renamePartCategory = (token: string, oldName: string, newName: string) =>
  requestJson<void>('/api/catalog/categories', { method: 'PATCH', body: JSON.stringify({ oldName, newName }) }, token);

export const deletePartCategory = (token: string, name: string) =>
  requestJson<void>(`/api/catalog/categories/${encodeURIComponent(name)}`, { method: 'DELETE' }, token);

export const listBikeModels = (token: string) => requestJson<BikeModelDto[]>('/api/catalog/models', { method: 'GET' }, token);
export const createBikeModel = (token: string, payload: { brand: string; modelName: string }) =>
  requestJson<BikeModelDto>('/api/catalog/models', { method: 'POST', body: JSON.stringify(payload) }, token);
export const listPackages = (token: string) => requestJson<PackageDto[]>('/api/catalog/packages', { method: 'GET' }, token);
export const createPackage = (
  token: string,
  payload: {
    name: string;
    brand: string;
    description?: string;
    items: { partItemId?: string | null; itemType: LineItemType; label: string; unitPrice: number; quantity: number }[];
  }
) => requestJson<PackageDto>('/api/catalog/packages', { method: 'POST', body: JSON.stringify(payload) }, token);
export const deletePackage = (token: string, id: string) =>
  requestJson<void>(`/api/catalog/packages/${id}`, { method: 'DELETE' }, token);
export const listPriceAudit = (token: string) => requestJson<AuditDto[]>('/api/catalog/audit', { method: 'GET' }, token);
export const getShopSettings = (token: string) => requestJson<ShopSettingsDto>('/api/shop/settings', { method: 'GET' }, token);
export const updateShopSettings = (
  token: string,
  payload: { gstEnabled?: boolean; gstPercent?: number; tamilWhatsapp?: boolean }
) => requestJson<ShopSettingsDto>('/api/shop/settings', { method: 'PATCH', body: JSON.stringify(payload) }, token);
export const listMechanics = (token: string) => requestJson<MechanicDto[]>('/api/shop/mechanics', { method: 'GET' }, token);
export const createMechanic = (
  token: string,
  payload: { name: string; specialty?: string; email?: string; accessRole?: 'ADMIN' | 'MECHANIC' }
) => requestJson<MechanicDto>('/api/shop/mechanics', { method: 'POST', body: JSON.stringify(payload) }, token);
export const updateMechanic = (
  token: string,
  id: string,
  payload: { name?: string; specialty?: string; email?: string; accessRole?: 'ADMIN' | 'MECHANIC' }
) => requestJson<MechanicDto>(`/api/shop/mechanics/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, token);
export const removeMechanic = (token: string, id: string) =>
  requestJson<void>(`/api/shop/mechanics/${id}`, { method: 'DELETE' }, token);

// Customer Pre-Booking Requests
export type ServiceRequestStatus = 'NEW' | 'ACCEPTED' | 'ARRIVED' | 'DECLINED';

export interface ExistingCustomerMatchDto {
  customerName: string;
  matchedBy: 'PHONE' | 'PLATE' | 'BOTH';
  visitCount: number;
  lastVisitAt: string | null;
}

export interface ServiceRequestDto {
  id: string;
  requestCode: string;
  trackingToken: string;
  trackingUrl: string | null;
  customerName: string;
  customerPhone: string;
  make: string;
  model: string;
  bikeLabel: string;
  plateNumber: string | null;
  complaints: string;
  packageId: string | null;
  packageName: string | null;
  expectedArrivalAt: string;
  arrivalSlot: string | null;
  status: ServiceRequestStatus;
  acceptedByName: string | null;
  acceptedAt: string | null;
  staffNote: string | null;
  convertedJobId: string | null;
  arrivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  modelInCatalog?: boolean;
  existingCustomer?: ExistingCustomerMatchDto | null;
}

export interface RequestListResponse {
  requests: ServiceRequestDto[];
  newCount: number;
  acceptedCount: number;
  arrivedCount: number;
  declinedCount: number;
}

export const listRequests = (token: string, includeHistory = false) =>
  requestJson<RequestListResponse>(
    `/api/requests${includeHistory ? '?includeHistory=true' : ''}`,
    { method: 'GET' },
    token
  );

export const acceptRequest = (token: string, id: string, staffNote?: string) =>
  requestJson<ServiceRequestDto>(
    `/api/requests/${id}/accept`,
    { method: 'PATCH', body: JSON.stringify({ staffNote }) },
    token
  );

export const declineRequest = (token: string, id: string, staffNote?: string) =>
  requestJson<ServiceRequestDto>(
    `/api/requests/${id}/decline`,
    { method: 'PATCH', body: JSON.stringify({ staffNote }) },
    token
  );

export const markRequestArrived = (
  token: string,
  id: string,
  payload: {
    plateNumber: string;
    mileageKm?: number;
    assignedMechanicLabel?: string;
    promisedAt?: string | null;
    estimatedCost?: number | null;
    jobType?: JobType;
    priority?: JobPriority;
    packageId?: string | null;
    clearPackage?: boolean;
    description?: string;
    initialParts?: { partItemId: string; quantity: number }[];
    saveModelToCatalog?: boolean;
  }
) =>
  requestJson<{ request: ServiceRequestDto; job: ServiceJobDto }>(
    `/api/requests/${id}/arrived`,
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );

export const getRequestWhatsappLink = (token: string, id: string) =>
  requestJson<{ url: string; message: string; trackingUrl: string }>(
    `/api/requests/${id}/whatsapp-link`,
    { method: 'GET' },
    token
  );

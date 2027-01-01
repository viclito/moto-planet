import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bell,
  Bike,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cog,
  CreditCard,
  Disc,
  Droplets,
  Home,
  Inbox,
  Layers,
  LayoutGrid,
  List,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Store,
  Timer,
  Trash2,
  User,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import {
  acceptRequest,
  apiUrl,
  createMechanic,
  createPart,
  declineRequest,
  deleteMyAccountApi,
  deletePackage,
  deletePartCategory,
  getRequestWhatsappLink,
  getShopSettings,
  getShopSummary,
  getWhatsappLink,
  intakeBike,
  listBikeModels,
  listJobs,
  listMechanics,
  listPackages,
  listParts,
  listPriceAudit,
  listRequests,
  removeMechanic,
  renamePartCategory,
  updateMechanic,
  deletePart,
  updateJobStatus,
  updatePart,
  updatePartPrice,
  updateShopSettings,
  type AuditDto,
  type AuthSession,
  type BikeModelDto,
  type JobPriority,
  type JobStatus,
  type JobType,
  type MechanicDto,
  type PackageDto,
  type PartDto,
  type ServiceJobDto,
  type ServiceRequestDto,
  type ShopSettingsDto,
  type ShopSummaryDto,
} from '../net/motoNet';
import { connectJobUpdates } from '../net/realtime';
import { AddPackageModal } from './AddPackageModal';
import { BikeArrivedModal } from './BikeArrivedModal';
import { DeliveryBillModal } from './DeliveryBillModal';
import { IntakeView } from './IntakeView';

type TabKey = 'home' | 'floor' | 'intake' | 'catalog' | 'profile';
type CatalogView = 'parts' | 'packages' | 'audit';
type ProfileSection = 'stats' | 'team' | 'settings';

interface DashboardProps {
  session: AuthSession;
  onSignOut: () => void;
}

const QUICK_BRANDS = ['KTM', 'Bajaj', 'Honda', 'TVS', 'Hero', 'Yamaha'];

const JOB_TYPE_PILLS: {
  key: JobType | 'ALL';
  label: string;
  icon: typeof Wrench;
  iconColor: string;
}[] = [
  { key: 'ALL', label: 'All Bikes', icon: LayoutGrid, iconColor: '#ff7a1a' },
  { key: 'QUICK_SERVICE', label: 'Quick Service', icon: Timer, iconColor: '#b34700' },
  { key: 'GENERAL_SERVICE', label: 'General', icon: Cog, iconColor: '#52524e' },
  { key: 'MAJOR_REPAIR', label: 'Major Repair', icon: Wrench, iconColor: '#52524e' },
  { key: 'ACCIDENT_REBUILD', label: 'Rebuild', icon: Bike, iconColor: '#b34700' },
  { key: 'TYRE_BRAKE', label: 'Brakes & Tyre', icon: Disc, iconColor: '#52524e' },
];

function formatElapsedShort(iso: string | null): string {
  if (!iso) return '0m';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'Today';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function formatEtaTime(iso: string | null, status: JobStatus): string {
  if (!iso) return status === 'READY' || status === 'DELIVERED' ? 'Done' : 'Active';
  const time = new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return status === 'READY' || status === 'DELIVERED' ? `Done ${time}` : `ETA ${time}`;
}

function getOverdueMinutes(job: ServiceJobDto): number {
  if (!job.promisedAt) return 0;
  if (
    job.status === 'READY' ||
    job.status === 'DELIVERED' ||
    job.status === 'COMPLETED' ||
    job.status === 'CANCELLED'
  ) {
    return 0;
  }
  const diffMs = Date.now() - new Date(job.promisedAt).getTime();
  if (diffMs <= 0) return 0;
  return Math.max(1, Math.floor(diffMs / 60000));
}

function formatOverdueDuration(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h${mins % 60 > 0 ? ` ${mins % 60}m` : ''}`;
  return `${Math.floor(hrs / 24)}d ${hrs % 24}h`;
}

function tomorrowAt11AmIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(11, 0, 0, 0);
  return d.toISOString();
}

function floorStatusMeta(status: JobStatus): { label: string; cls: string } {
  if (status === 'READY') return { label: 'Ready', cls: 'ready' };
  if (status === 'WAITING_PARTS') return { label: 'Waiting Parts', cls: 'parts' };
  if (status === 'DELIVERED' || status === 'COMPLETED') return { label: 'Delivered', cls: 'done' };
  if (status === 'CANCELLED') return { label: 'Cancelled', cls: 'done' };
  return { label: status === 'IN_PROGRESS' ? 'In Progress' : status.replace(/_/g, ' '), cls: 'bay' };
}

export function Dashboard({ session, onSignOut }: DashboardProps) {
  const isAdmin = session.user.role === 'ADMIN';
  const isStaff = session.user.role === 'MECHANIC' || isAdmin;
  const rawFirst = session.user.displayName.trim().split(/\s+/)[0] || 'Rider';
  const firstName = rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1);
  const now = new Date();
  const dayName = now.toLocaleDateString('en-IN', { weekday: 'long' });
  const dayNum = now.getDate();
  const monthShort = now.toLocaleDateString('en-IN', { month: 'short' });

  const [tab, setTab] = useState<TabKey>('home');
  const [profileSection, setProfileSection] = useState<ProfileSection>(isAdmin ? 'stats' : 'settings');
  const [jobs, setJobs] = useState<ServiceJobDto[]>([]);
  const [requests, setRequests] = useState<ServiceRequestDto[]>([]);
  const [arrivingRequest, setArrivingRequest] = useState<ServiceRequestDto | null>(null);
  const [decliningReqId, setDecliningReqId] = useState<string | null>(null);
  const [reqViewMode, setReqViewMode] = useState<'cards' | 'list'>('cards');
  const reqRailRef = useRef<HTMLDivElement | null>(null);
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const notifWrapRef = useRef<HTMLDivElement | null>(null);
  const [summary, setSummary] = useState<ShopSummaryDto | null>(null);
  const [summaryRange, setSummaryRange] = useState<'DAY' | 'WEEK' | 'MONTH'>('DAY');
  const [parts, setParts] = useState<PartDto[]>([]);
  const [bikeModels, setBikeModels] = useState<BikeModelDto[]>([]);
  const [packages, setPackages] = useState<PackageDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditDto[]>([]);
  const [mechanics, setMechanics] = useState<MechanicDto[]>([]);
  const [settings, setSettings] = useState<ShopSettingsDto | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [clockTick, setClockTick] = useState(0);
  const [extendingJobId, setExtendingJobId] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const notifiedOverdueRef = useRef<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Home & Floor filters
  const [searchHome, setSearchHome] = useState('');
  const [selectedJobType, setSelectedJobType] = useState<JobType | 'ALL'>('ALL');
  const [floorFilter, setFloorFilter] = useState<'ALL' | 'REQUESTS' | 'OVERDUE' | 'BAY' | 'PARTS' | 'READY' | 'DONE'>('ALL');
  const [selectedJob, setSelectedJob] = useState<ServiceJobDto | null>(null);

  // Catalog state
  const [catalogView, setCatalogView] = useState<CatalogView>('parts');
  const [catBrand, setCatBrand] = useState('ALL');
  const [catQuery, setCatQuery] = useState('');
  const [showAddPartModal, setShowAddPartModal] = useState(false);
  const [editingPartId, setEditingPartId] = useState<string | null>(null);
  const [editingPrice, setEditingPrice] = useState('');
  const [editingFullPart, setEditingFullPart] = useState<PartDto | null>(null);
  const [editFullBrand, setEditFullBrand] = useState('UNIVERSAL');
  const [editFullBrandCustom, setEditFullBrandCustom] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editFullCategory, setEditFullCategory] = useState('PART');
  const [editFullModelId, setEditFullModelId] = useState('');
  const [editFullPrice, setEditFullPrice] = useState('');
  const [confirmDeletePart, setConfirmDeletePart] = useState(false);
  const [newPartBrand, setNewPartBrand] = useState('KTM');
  const [newPartName, setNewPartName] = useState('');
  const [newPartCategory, setNewPartCategory] = useState('PART');
  const [addingPartCategory, setAddingPartCategory] = useState(false);
  const [managingCategories, setManagingCategories] = useState(false);
  const [editingCatName, setEditingCatName] = useState<string | null>(null);
  const [editingCatDraft, setEditingCatDraft] = useState('');
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [customCategories, setCustomCategories] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('mp_custom_part_categories');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [newPartPrice, setNewPartPrice] = useState('');

  // Add Package modal state
  const [showAddPkgModal, setShowAddPkgModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Team / Mechanics editor state
  const [editingMechId, setEditingMechId] = useState<string | null>(null);
  const [editMechName, setEditMechName] = useState('');
  const [editMechSpec, setEditMechSpec] = useState('');
  const [editMechEmail, setEditMechEmail] = useState('');
  const [editMechRole, setEditMechRole] = useState<'ADMIN' | 'MECHANIC'>('MECHANIC');
  const [newMechName, setNewMechName] = useState('');
  const [newMechSpec, setNewMechSpec] = useState('');
  const [newMechEmail, setNewMechEmail] = useState('');
  const [newMechRole, setNewMechRole] = useState<'ADMIN' | 'MECHANIC'>('MECHANIC');

  const currency = settings?.currencySymbol ?? '₹';

  async function refreshAll(range = summaryRange) {
    setError(null);
    try {
      const [jobRows, partRows, modelRows, pkgRows, mechRows, shopCfg, reqData] = await Promise.all([
        listJobs(session.accessToken),
        listParts(session.accessToken),
        listBikeModels(session.accessToken),
        listPackages(session.accessToken),
        listMechanics(session.accessToken),
        getShopSettings(session.accessToken),
        isStaff ? listRequests(session.accessToken).catch(() => null) : Promise.resolve(null),
      ]);
      setJobs(jobRows);
      setParts(partRows);
      setBikeModels(modelRows);
      setPackages(pkgRows);
      setMechanics(mechRows);
      setSettings(shopCfg);
      if (reqData) setRequests(reqData.requests);
      if (isAdmin) {
        const [sum, audit] = await Promise.all([
          getShopSummary(session.accessToken, range),
          listPriceAudit(session.accessToken),
        ]);
        setSummary(sum);
        setAuditLogs(audit);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Moto Planet.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshAll('DAY');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.accessToken]);

  useEffect(() => {
    if (!isAdmin) return;
    getShopSummary(session.accessToken, summaryRange).then(setSummary).catch(() => {});
  }, [summaryRange, session.accessToken, isAdmin]);

  useEffect(() => {
    return connectJobUpdates(
      session,
      (updated) => {
        setJobs((prev) => {
          const i = prev.findIndex((j) => j.id === updated.id);
          if (i === -1) return [updated, ...prev];
          const next = [...prev];
          next[i] = updated;
          return next;
        });
        setSelectedJob((cur) => (cur && cur.id === updated.id ? updated : cur));
      },
      setWsConnected,
      (snapshot) => {
        setJobs(snapshot);
        setSelectedJob((curr) => (curr ? snapshot.find((j) => j.id === curr.id) ?? curr : null));
      }
    );
  }, [session]);

  // Auto-dismiss floating toast notices after 3.5 seconds
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Live 60s clock ticker so elapsed custody times stay real-time
  useEffect(() => {
    const id = window.setInterval(() => setClockTick((t) => t + 1), 60000);
    return () => window.clearInterval(id);
  }, []);

  // Poll incoming customer booking requests every 5s while tab is visible
  useEffect(() => {
    if (!isStaff) return;
    let cancelled = false;
    const pollReqs = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      listRequests(session.accessToken)
        .then((res) => {
          if (!cancelled) setRequests(res.requests);
        })
        .catch(() => {});
    };
    const id = window.setInterval(pollReqs, 5000);
    const onVis = () => {
      if (document.visibilityState === 'visible') pollReqs();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isStaff, session.accessToken]);

  const newRequests = useMemo(() => requests.filter((r) => r.status === 'NEW'), [requests]);
  const acceptedRequests = useMemo(() => requests.filter((r) => r.status === 'ACCEPTED'), [requests]);

  useEffect(() => {
    if (!showNotifMenu) return;
    function onPointerDown(e: MouseEvent) {
      if (notifWrapRef.current && !notifWrapRef.current.contains(e.target as Node)) {
        setShowNotifMenu(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setShowNotifMenu(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showNotifMenu]);

  async function handleAcceptBooking(req: ServiceRequestDto) {
    setBusy(true);
    setError(null);
    try {
      const updated = await acceptRequest(session.accessToken, req.id);
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setNotice(`Accepted ${updated.requestCode} — awaiting ${updated.customerName}'s arrival.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept booking.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeclineBooking(req: ServiceRequestDto) {
    setBusy(true);
    setError(null);
    try {
      await declineRequest(session.accessToken, req.id);
      setRequests((prev) => prev.filter((r) => r.id !== req.id));
      setDecliningReqId(null);
      setNotice(`Declined booking ${req.requestCode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not decline booking.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestWhatsapp(req: ServiceRequestDto) {
    try {
      const wa = await getRequestWhatsappLink(session.accessToken, req.id);
      window.open(wa.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open WhatsApp.');
    }
  }

  const activeCounts = useMemo(() => {
    const map: Record<string, number> = { ALL: 0 };
    for (const j of jobs) {
      if (j.status === 'DELIVERED' || j.status === 'COMPLETED' || j.status === 'CANCELLED') continue;
      map.ALL += 1;
      map[j.jobType] = (map[j.jobType] ?? 0) + 1;
    }
    return map;
  }, [jobs]);

  const homeJobs = useMemo(() => {
    const q = searchHome.trim().toLowerCase();
    return jobs
      .filter((j) => {
        if (j.status === 'DELIVERED' || j.status === 'COMPLETED' || j.status === 'CANCELLED') return false;
        if (selectedJobType !== 'ALL' && j.jobType !== selectedJobType) return false;
        if (!q) return true;
        return (
          (j.plateNumber ?? '').toLowerCase().includes(q) ||
          (j.vehicleLabel ?? '').toLowerCase().includes(q) ||
          j.customerName.toLowerCase().includes(q) ||
          (j.customerPhone ?? '').toLowerCase().includes(q) ||
          j.title.toLowerCase().includes(q) ||
          j.jobCode.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(a.receivedAt ?? a.createdAt).getTime() - new Date(b.receivedAt ?? b.createdAt).getTime());
  }, [jobs, searchHome, selectedJobType]);

  const runningFloorBill = useMemo(() => {
    return jobs
      .filter((j) => j.status !== 'DELIVERED' && j.status !== 'COMPLETED' && j.status !== 'CANCELLED')
      .reduce((sum, j) => sum + Number(j.totalAmount ?? 0), 0);
  }, [jobs]);

  const overdueJobs = useMemo(() => {
    void clockTick;
    return jobs.filter((j) => getOverdueMinutes(j) > 0);
  }, [jobs, clockTick]);

  // Notify mechanic automatically whenever an active bike passes its promised delivery ETA
  useEffect(() => {
    if (!isStaff || overdueJobs.length === 0) return;
    const newlyOverdue = overdueJobs.filter((j) => !notifiedOverdueRef.current.has(j.id));
    if (newlyOverdue.length === 0) return;
    for (const j of newlyOverdue) {
      notifiedOverdueRef.current.add(j.id);
    }
    const first = newlyOverdue[0];
    const bikeTitle = `${first.vehicleLabel ?? 'Bike'} (${first.plateNumber ?? first.jobCode})`;
    const msg =
      newlyOverdue.length === 1
        ? `Overdue: ${bikeTitle} passed its delivery ETA.`
        : `${newlyOverdue.length} bikes passed their delivery ETA (incl. ${bikeTitle}).`;
    setNotice(msg);

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('Moto Planet — Delivery ETA Exceeded', { body: msg });
      } catch {
        // ignore browser notification restrictions
      }
    }
  }, [overdueJobs, isStaff]);

  const floorCounts = useMemo(() => {
    void clockTick;
    let all = 0;
    let bay = 0;
    let waitingParts = 0;
    let ready = 0;
    let overdue = 0;
    for (const j of jobs) {
      if (j.status === 'DELIVERED' || j.status === 'COMPLETED' || j.status === 'CANCELLED') continue;
      all += 1;
      if (getOverdueMinutes(j) > 0) overdue += 1;
      if (j.status === 'WAITING_PARTS') waitingParts += 1;
      else if (j.status === 'READY') ready += 1;
      else bay += 1;
    }
    return { all, bay, waitingParts, ready, overdue };
  }, [jobs, clockTick]);

  const visibleJobs = useMemo(() => {
    void clockTick;
    const q = searchHome.trim().toLowerCase();
    return jobs
      .filter((j) => {
        const isDone = j.status === 'DELIVERED' || j.status === 'COMPLETED' || j.status === 'CANCELLED';
        if (floorFilter === 'DONE') {
          if (!isDone) return false;
        } else {
          if (isDone) return false;
          if (floorFilter === 'OVERDUE' && getOverdueMinutes(j) <= 0) return false;
          if (floorFilter === 'BAY' && (j.status === 'WAITING_PARTS' || j.status === 'READY')) return false;
          if (floorFilter === 'PARTS' && j.status !== 'WAITING_PARTS') return false;
          if (floorFilter === 'READY' && j.status !== 'READY') return false;
        }
        if (!q) return true;
        return (
          (j.plateNumber ?? '').toLowerCase().includes(q) ||
          (j.vehicleLabel ?? '').toLowerCase().includes(q) ||
          j.customerName.toLowerCase().includes(q) ||
          (j.customerPhone ?? '').toLowerCase().includes(q) ||
          j.title.toLowerCase().includes(q) ||
          j.jobCode.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(a.receivedAt ?? a.createdAt).getTime() - new Date(b.receivedAt ?? b.createdAt).getTime());
  }, [jobs, searchHome, floorFilter, clockTick]);

  const dynamicBrands = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const customSaved: string[] = (() => {
      try {
        const raw = window.localStorage.getItem('mp_custom_brands');
        const parsed = raw ? (JSON.parse(raw) as unknown) : [];
        return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
      } catch {
        return [];
      }
    })();
    for (const raw of [...QUICK_BRANDS, ...bikeModels.map((m) => m.brand), ...parts.map((p) => p.brand), ...customSaved]) {
      const clean = raw.trim();
      if (!clean || clean.toUpperCase() === 'ALL' || clean.toUpperCase() === 'UNIVERSAL') continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
    return out;
  }, [bikeModels, parts]);

  const dynamicCategories = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of ['PART', 'OIL', 'CONSUMABLE', ...parts.map((p) => p.category), ...customCategories]) {
      const clean = raw.trim().toUpperCase();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return out;
  }, [parts, customCategories]);

  function handleAddPartCategory() {
    const clean = newCategoryInput.trim().toUpperCase();
    if (!clean) return;
    if (!dynamicCategories.includes(clean)) {
      const next = [...customCategories, clean];
      setCustomCategories(next);
      try {
        window.localStorage.setItem('mp_custom_part_categories', JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
    }
    setNewPartCategory(clean);
    setNewCategoryInput('');
    setAddingPartCategory(false);
  }

  async function handleRenameCategory(oldName: string) {
    const nextName = editingCatDraft.trim().toUpperCase();
    if (!nextName || nextName === oldName) {
      setEditingCatName(null);
      return;
    }
    setBusy(true);
    try {
      await renamePartCategory(session.accessToken, oldName, nextName);
      setParts((prev) => prev.map((p) => (p.category.toUpperCase() === oldName ? { ...p, category: nextName } : p)));
      setCustomCategories((prev) => {
        const mapped = prev.map((c) => (c.toUpperCase() === oldName ? nextName : c));
        const next = mapped.includes(nextName) ? mapped : [...mapped, nextName];
        try {
          window.localStorage.setItem('mp_custom_part_categories', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (newPartCategory === oldName) setNewPartCategory(nextName);
      setEditingCatName(null);
      setNotice(`Renamed category to ${nextName.charAt(0) + nextName.slice(1).toLowerCase()}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename category.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCategory(catName: string) {
    if (catName === 'PART') return;
    setBusy(true);
    try {
      await deletePartCategory(session.accessToken, catName);
      setParts((prev) => prev.map((p) => (p.category.toUpperCase() === catName ? { ...p, category: 'PART' } : p)));
      setCustomCategories((prev) => {
        const next = prev.filter((c) => c.toUpperCase() !== catName);
        try {
          window.localStorage.setItem('mp_custom_part_categories', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (newPartCategory === catName) setNewPartCategory('PART');
      setNotice(`Deleted category (moved parts to Part)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete category.');
    } finally {
      setBusy(false);
    }
  }

  const visibleParts = useMemo(() => {
    const q = catQuery.trim().toLowerCase();
    return parts.filter((p) => {
      const b = catBrand === 'ALL' || p.brand.toLowerCase() === catBrand.toLowerCase() || (catBrand === 'UNIVERSAL' && p.brand === 'UNIVERSAL');
      const m = !q || p.name.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q);
      return b && m;
    });
  }, [parts, catBrand, catQuery]);

  async function handleIntakeSubmit(payload: {
    customerName: string;
    customerPhone: string;
    make: string;
    model: string;
    plateNumber: string;
    mileageKm: number;
    bikeModelId: string | null;
    title: string;
    description?: string | null;
    jobType: JobType;
    priority: JobPriority;
    assignedMechanicLabel: string;
    promisedAt: string | null;
    packageId?: string | null;
    estimatedCost?: number | null;
    initialParts?: { partItemId: string; quantity: number }[];
    shareWhatsapp?: boolean;
  }): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { shareWhatsapp, ...body } = payload;
      const created = await intakeBike(session.accessToken, body);
      setJobs((prev) => [created, ...prev.filter((j) => j.id !== created.id)]);
      if (shareWhatsapp) {
        try {
          const wa = await getWhatsappLink(session.accessToken, created.id);
          window.open(wa.url, '_blank', 'noopener,noreferrer');
        } catch {
          // ignore popup failure, job is already saved
        }
      }
      if (!payload.bikeModelId) {
        listBikeModels(session.accessToken).then(setBikeModels).catch(() => {});
      }
      setNotice(`Checked in ${created.jobCode} · Live tracking ready`);
      setTab('floor');
      if (isAdmin) getShopSummary(session.accessToken, summaryRange).then(setSummary).catch(() => {});
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-in failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickExtendEta(job: ServiceJobDto, nextIso: string) {
    setBusy(true);
    setError(null);
    try {
      const label = new Date(nextIso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      });
      const updated = await updateJobStatus(
        session.accessToken,
        job.id,
        job.status,
        `Delivery ETA extended to ${label}`,
        nextIso
      );
      setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
      setSelectedJob((cur) => (cur && cur.id === updated.id ? updated : cur));
      notifiedOverdueRef.current.delete(job.id);
      setExtendingJobId(null);
      setNotice(`Extended ETA for ${updated.plateNumber ?? updated.jobCode} to ${label}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not extend delivery time.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableAlerts() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
      if (res === 'granted') {
        setNotice('Overdue delivery alerts enabled.');
      }
    } catch {
      // ignore permission errors
    }
  }

  async function handleQuickWhatsapp(job: ServiceJobDto) {
    setError(null);
    try {
      const wa = await getWhatsappLink(session.accessToken, job.id);
      window.open(wa.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open WhatsApp.');
    }
  }

  async function handleSavePartPrice(partId: string) {
    const val = Number(editingPrice);
    if (!Number.isFinite(val) || val < 0) return;
    setBusy(true);
    try {
      const updated = await updatePartPrice(session.accessToken, partId, val);
      setParts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setEditingPartId(null);
      setNotice(`Updated ${updated.name} to ${currency}${Number(updated.defaultPrice).toFixed(0)}`);
      listPriceAudit(session.accessToken).then(setAuditLogs).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Price update failed.');
    } finally {
      setBusy(false);
    }
  }

  function openFullEditPart(part: PartDto) {
    setEditingPartId(null);
    setEditingFullPart(part);
    setEditFullBrand(part.brand || 'UNIVERSAL');
    setEditFullBrandCustom('');
    setEditFullName(part.name);
    setEditFullCategory(part.category.toUpperCase());
    setEditFullModelId(part.bikeModelId ?? '');
    setEditFullPrice(String(part.defaultPrice));
    setConfirmDeletePart(false);
  }

  async function handleSaveFullPart(event: FormEvent) {
    event.preventDefault();
    if (!editingFullPart) return;
    const finalBrand = editFullBrandCustom.trim() || editFullBrand.trim() || 'UNIVERSAL';
    const finalName = editFullName.trim();
    const finalPrice = Number(editFullPrice);
    if (!finalName || !Number.isFinite(finalPrice) || finalPrice < 0) {
      setError('Enter a valid part name and rate.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await updatePart(session.accessToken, editingFullPart.id, {
        brand: finalBrand,
        name: finalName,
        category: editFullCategory,
        bikeModelId: editFullModelId || null,
        clearBikeModel: !editFullModelId,
        defaultPrice: finalPrice,
      });
      setParts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setEditingFullPart(null);
      setNotice(`Saved changes to ${updated.name}`);
      listPriceAudit(session.accessToken).then(setAuditLogs).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update part.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteFullPart() {
    if (!editingFullPart) return;
    setBusy(true);
    setError(null);
    try {
      const removed = editingFullPart;
      await deletePart(session.accessToken, removed.id);
      setParts((prev) => prev.filter((p) => p.id !== removed.id));
      setEditingFullPart(null);
      setConfirmDeletePart(false);
      setNotice(`Deleted ${removed.name} from catalog`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete part.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCatalogPart(event: FormEvent) {
    event.preventDefault();
    const price = Number(newPartPrice);
    if (!newPartName.trim() || !Number.isFinite(price) || price < 0) return;
    setBusy(true);
    try {
      const created = await createPart(session.accessToken, {
        brand: newPartBrand,
        name: newPartName.trim(),
        category: newPartCategory,
        defaultPrice: price,
      });
      setParts((prev) => [created, ...prev]);
      setNewPartName('');
      setNewPartPrice('');
      setShowAddPartModal(false);
      setNotice(`Added ${created.name} (${currency}${Number(created.defaultPrice).toFixed(0)})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add part.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleSetting(key: 'gstEnabled' | 'tamilWhatsapp') {
    if (!settings) return;
    try {
      setSettings(await updateShopSettings(session.accessToken, { [key]: !settings[key] }));
      setNotice('Settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save setting.');
    }
  }

  async function handleAddMechanic(event: FormEvent) {
    event.preventDefault();
    if (newMechName.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createMechanic(session.accessToken, {
        name: newMechName.trim(),
        specialty: newMechSpec.trim() || undefined,
        email: newMechEmail.trim() || undefined,
        accessRole: newMechRole,
      });
      setMechanics((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setNewMechName('');
      setNewMechSpec('');
      setNewMechEmail('');
      setNewMechRole('MECHANIC');
      setNotice(`Added ${created.name} to team`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add employee.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMechanic(id: string) {
    if (editMechName.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateMechanic(session.accessToken, id, {
        name: editMechName.trim(),
        specialty: editMechSpec.trim(),
        email: editMechEmail.trim(),
        accessRole: editMechRole,
      });
      setMechanics((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditingMechId(null);
      setNotice(`Updated ${updated.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update employee.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMechanic(id: string, name: string) {
    setBusy(true);
    try {
      await removeMechanic(session.accessToken, id);
      setMechanics((prev) => prev.filter((m) => m.id !== id));
      setNotice(`Removed ${name} from active team`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove mechanic.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePackage(id: string, name: string) {
    setBusy(true);
    try {
      await deletePackage(session.accessToken, id);
      setPackages((prev) => prev.filter((p) => p.id !== id));
      setNotice(`Deleted ${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete package.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount() {
    setBusy(true);
    try {
      await deleteMyAccountApi(session.accessToken);
      onSignOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete account.');
      setBusy(false);
    }
  }

  const maxBar = Math.max(1, ...(summary?.dailyBars.map((b) => b.deliveredCount) ?? [1]));
  const alertCount = isStaff ? newRequests.length + overdueJobs.length : 0;

  function renderNotificationsControl() {
    return (
      <div className="notif-wrap" ref={notifWrapRef}>
        <button
          type="button"
          className={`circle-btn notif-bell-btn ${showNotifMenu ? 'is-open' : ''}`}
          onClick={() => setShowNotifMenu((v) => !v)}
          aria-label={alertCount > 0 ? `Notifications (${alertCount})` : 'Notifications'}
          aria-expanded={showNotifMenu}
          aria-haspopup="true"
        >
          <Bell size={18} color={alertCount > 0 || wsConnected ? 'var(--orange-burnt)' : 'var(--ink-muted)'} />
          {alertCount > 0 && <span className="notif-bell-badge">{alertCount > 9 ? '9+' : alertCount}</span>}
        </button>

        {showNotifMenu && (
          <div className="notif-popover" role="menu" aria-label="Notifications">
            <div className="notif-popover-head">
              <strong>Notifications</strong>
              <span className={`notif-sync-dot ${wsConnected ? 'is-online' : ''}`}>
                {wsConnected ? 'Live' : 'Syncing'}
              </span>
            </div>

            <div className="notif-popover-list">
              {isStaff && newRequests.length > 0 && (
                <button
                  type="button"
                  className="notif-item is-highlight"
                  onClick={() => {
                    setShowNotifMenu(false);
                    setFloorFilter('REQUESTS');
                    setTab('floor');
                  }}
                >
                  <span className="notif-item-icon is-orange"><Inbox size={15} /></span>
                  <span className="notif-item-copy">
                    <strong>
                      {newRequests.length === 1
                        ? '1 new booking request'
                        : `${newRequests.length} new booking requests`}
                    </strong>
                    <small>Tap to accept or decline</small>
                  </span>
                  <ChevronRight size={15} color="var(--ink-soft)" />
                </button>
              )}

              {isStaff && overdueJobs.length > 0 && (
                <button
                  type="button"
                  className="notif-item is-danger"
                  onClick={() => {
                    setShowNotifMenu(false);
                    setFloorFilter('OVERDUE');
                    setTab('floor');
                  }}
                >
                  <span className="notif-item-icon is-red"><AlertTriangle size={15} /></span>
                  <span className="notif-item-copy">
                    <strong>
                      {overdueJobs.length === 1
                        ? '1 bike past delivery ETA'
                        : `${overdueJobs.length} bikes past delivery ETA`}
                    </strong>
                    <small>Tap to notify or extend time</small>
                  </span>
                  <ChevronRight size={15} color="var(--ink-soft)" />
                </button>
              )}

              {isStaff && acceptedRequests.length > 0 && (
                <button
                  type="button"
                  className="notif-item"
                  onClick={() => {
                    setShowNotifMenu(false);
                    setFloorFilter('REQUESTS');
                    setTab('floor');
                  }}
                >
                  <span className="notif-item-icon"><Calendar size={15} /></span>
                  <span className="notif-item-copy">
                    <strong>
                      {acceptedRequests.length === 1
                        ? '1 accepted bike awaiting arrival'
                        : `${acceptedRequests.length} accepted bikes awaiting arrival`}
                    </strong>
                    <small>Inspect &amp; check in when it arrives</small>
                  </span>
                  <ChevronRight size={15} color="var(--ink-soft)" />
                </button>
              )}

              {(!isStaff || (newRequests.length === 0 && overdueJobs.length === 0 && acceptedRequests.length === 0)) && (
                <div className="notif-empty">
                  <CheckCircle2 size={20} color="var(--orange-burnt)" />
                  <span>All caught up — no new requests or overdue bikes.</span>
                </div>
              )}
            </div>

            <div className="notif-popover-foot">
              {isStaff && notifPermission === 'default' && (
                <button
                  type="button"
                  className="notif-foot-btn"
                  onClick={() => {
                    void handleEnableAlerts();
                  }}
                >
                  Enable Alerts
                </button>
              )}
              <button
                type="button"
                className="notif-foot-btn is-primary"
                onClick={() => {
                  setShowNotifMenu(false);
                  void refreshAll(summaryRange).then(() => setNotice('Synced latest shop data.'));
                }}
              >
                <RefreshCw size={13} />
                Refresh
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="app-shell" style={tab === 'intake' ? { paddingBottom: 24 } : undefined}>
      {/* Unified Symmetrical Top Header */}
      {tab === 'floor' ? (
        <header className="app-header">
          <div className="header-brand">
            <div className="brand-logo-tile">
              <img src="/mp-logo-mark.svg" alt="Moto Planet" />
            </div>
            <div className="header-brand-text">
              <div className="floor-brand-name">Moto Planet</div>
              <div className="floor-brand-sub">Keezh Pammam · Floor</div>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="Main navigation">
            <button type="button" className="desk-tab" onClick={() => setTab('home')}>Home</button>
            <button type="button" className="desk-tab active" onClick={() => setTab('floor')}>Floor</button>
            <button type="button" className="desk-tab" onClick={() => setTab('catalog')}>Parts</button>
            <button type="button" className="desk-tab" onClick={() => setTab('profile')}>Profile</button>
          </nav>

          <div className="header-actions">
            {renderNotificationsControl()}
            {isStaff && (
              <button type="button" className="receive-top-btn" onClick={() => setTab('intake')}>
                <Plus size={16} strokeWidth={2.6} />
                Receive
              </button>
            )}
          </div>
        </header>
      ) : (
        <header className="app-header">
          <div className="header-brand">
            <div className="brand-logo-tile">
              <img src="/mp-logo-mark.svg" alt="Moto Planet" />
            </div>
            <div className="header-brand-text">
              <h1 className="greeting-title">Hello, {firstName}</h1>
              <div className="greeting-loc">
                <MapPin size={13} color="var(--orange-burnt)" />
                <span>Moto Planet · Marthandam</span>
              </div>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="Main navigation">
            <button type="button" className={`desk-tab ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>Home</button>
            <button type="button" className={`desk-tab ${tab === 'intake' ? 'active' : ''}`} onClick={() => setTab('floor')}>Floor</button>
            <button type="button" className={`desk-tab ${tab === 'catalog' ? 'active' : ''}`} onClick={() => setTab('catalog')}>Parts</button>
            <button type="button" className={`desk-tab ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>Profile</button>
          </nav>

          <div className="header-actions">
            {renderNotificationsControl()}
            <button type="button" className="avatar-circle" onClick={() => setTab('profile')} aria-label="Profile and settings">
              {firstName.slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>
      )}

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}
      {notice && (
        <div className="floating-toast" role="status" aria-live="polite">
          <CheckCircle2 size={16} color="var(--orange-bright)" />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"><X size={15} /></button>
        </div>
      )}

      {loading ? (
        <div className="card" style={{ textAlign: 'center', padding: 36, color: 'var(--ink-muted)' }}>
          Loading Moto Planet...
        </div>
      ) : tab === 'home' ? (
        <>
          {/* Incoming Customer Booking Requests (Single Ticket · Horizontal Rail · Compact List) */}
          {isStaff && newRequests.length > 0 && (() => {
            const openQueue = () => {
              setFloorFilter('REQUESTS');
              setTab('floor');
            };
            const scrollRail = (dir: -1 | 1) => {
              reqRailRef.current?.scrollBy({ left: dir * 328, behavior: 'smooth' });
            };
            const renderTicket = (req: ServiceRequestDto, inRail: boolean) => {
              const elapsed = formatElapsedShort(req.createdAt);
              const arrivedWhen = new Date(req.expectedArrivalAt).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
              });
              const brandCode = (req.make || 'MP').slice(0, 3).toUpperCase();
              return (
                <article
                  key={req.id}
                  className={`req-ticket ${inRail ? 'is-rail-item' : ''}`}
                  aria-label={`Booking request ${req.requestCode}`}
                >
                  <div className="req-ticket-top">
                    <div className="req-ticket-id-group">
                      <span className="req-ticket-id mono">{req.requestCode}</span>
                      <span className="req-ticket-status is-pending">
                        <span className="req-ticket-dot" aria-hidden="true" />
                        Pending
                      </span>
                    </div>
                    <div className="req-ticket-top-right">
                      <span className="req-ticket-age">{elapsed === '0m' ? 'Just now' : `${elapsed} ago`}</span>
                      {!inRail && (
                        <button type="button" className="req-ticket-viewall" onClick={openQueue}>
                          Queue
                          <ChevronRight size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="req-ticket-entity">
                    <div className="req-ticket-monogram mono" aria-hidden="true">{brandCode}</div>
                    <div className="req-ticket-entity-copy">
                      <div className="req-ticket-title-row">
                        <strong>{req.bikeLabel}</strong>
                        {req.modelInCatalog === false && (
                          <span className="req-tag-custom">New model</span>
                        )}
                        {req.existingCustomer && (
                          <span className="req-tag-returning">
                            Returning{req.existingCustomer.visitCount > 0 ? ` · ${req.existingCustomer.visitCount}` : ''}
                          </span>
                        )}
                        {req.packageName && (
                          <span className="req-ticket-pkg">{req.packageName}</span>
                        )}
                      </div>
                      <div className="req-ticket-owner">
                        {req.customerName} · <span className="mono">{req.customerPhone}</span>
                      </div>
                    </div>
                  </div>

                  <p className="req-ticket-complaint">{req.complaints}</p>

                  <div className="req-ticket-bottom">
                    <div className="req-ticket-specs">
                      <span className="req-ticket-spec">
                        <Calendar size={13} />
                        {arrivedWhen}
                      </span>
                      {req.arrivalSlot && (
                        <>
                          <span className="req-ticket-spec-sep" aria-hidden="true" />
                          <span className="req-ticket-spec">
                            <Clock size={13} />
                            {req.arrivalSlot}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="req-ticket-actions">
                      {decliningReqId === req.id ? (
                        <div className="req-ticket-confirm-row">
                          <button
                            type="button"
                            className="req-ticket-btn is-danger"
                            disabled={busy}
                            onClick={() => void handleDeclineBooking(req)}
                          >
                            Confirm Decline
                          </button>
                          <button
                            type="button"
                            className="req-ticket-btn is-outline"
                            onClick={() => setDecliningReqId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="req-ticket-btn is-outline"
                            disabled={busy}
                            onClick={() => setDecliningReqId(req.id)}
                          >
                            Decline
                          </button>
                          <button
                            type="button"
                            className="req-ticket-btn is-primary"
                            disabled={busy}
                            onClick={() => void handleAcceptBooking(req)}
                          >
                            Accept
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            };

            if (newRequests.length === 1) {
              return (
                <section role="status" aria-label="New customer booking request">
                  {renderTicket(newRequests[0], false)}
                </section>
              );
            }

            const listPreview = newRequests.slice(0, 4);
            const hiddenCount = newRequests.length - listPreview.length;

            return (
              <section className="req-inbox-shell" role="status" aria-label="Incoming customer booking requests">
                <div className="req-inbox-head">
                  <div className="req-inbox-title-wrap">
                    <h2 className="req-inbox-title">Booking Requests</h2>
                    <span className="req-inbox-count mono">{newRequests.length}</span>
                  </div>
                  <div className="req-inbox-controls">
                    <div className="req-view-toggle" role="group" aria-label="Requests view mode">
                      <button
                        type="button"
                        className={`req-view-btn ${reqViewMode === 'cards' ? 'is-active' : ''}`}
                        onClick={() => setReqViewMode('cards')}
                        aria-label="Scrollable cards view"
                        title="Cards"
                      >
                        <LayoutGrid size={13} />
                      </button>
                      <button
                        type="button"
                        className={`req-view-btn ${reqViewMode === 'list' ? 'is-active' : ''}`}
                        onClick={() => setReqViewMode('list')}
                        aria-label="Compact list view"
                        title="List"
                      >
                        <List size={13} />
                      </button>
                    </div>
                    {reqViewMode === 'cards' && newRequests.length > 2 && (
                      <div className="req-rail-nav" aria-label="Scroll requests">
                        <button
                          type="button"
                          className="req-rail-arrow"
                          onClick={() => scrollRail(-1)}
                          aria-label="Previous request"
                        >
                          <ChevronLeft size={14} />
                        </button>
                        <button
                          type="button"
                          className="req-rail-arrow"
                          onClick={() => scrollRail(1)}
                          aria-label="Next request"
                        >
                          <ChevronRight size={14} />
                        </button>
                      </div>
                    )}
                    <button type="button" className="req-ticket-viewall" onClick={openQueue}>
                      View all
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>

                {reqViewMode === 'cards' ? (
                  <div className="req-rail" ref={reqRailRef}>
                    {newRequests.map((req) => renderTicket(req, true))}
                  </div>
                ) : (
                  <div className="req-list-card">
                    {listPreview.map((req) => {
                      const brandCode = (req.make || 'MP').slice(0, 3).toUpperCase();
                      const arrivedWhen = new Date(req.expectedArrivalAt).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                      });
                      const elapsed = formatElapsedShort(req.createdAt);
                      return (
                        <div key={req.id} className="req-list-row">
                          <div className="req-list-monogram mono" aria-hidden="true">{brandCode}</div>
                          <div className="req-list-main">
                            <div className="req-list-title-row">
                              <strong>{req.bikeLabel}</strong>
                              <span className="req-ticket-id mono">{req.requestCode}</span>
                              {req.existingCustomer && (
                                <span className="req-tag-returning">Returning</span>
                              )}
                              {req.modelInCatalog === false && (
                                <span className="req-tag-custom">New model</span>
                              )}
                            </div>
                            <div className="req-list-sub">
                              {req.customerName} · {arrivedWhen}
                              {req.arrivalSlot ? ` · ${req.arrivalSlot.split(' (')[0]}` : ''}
                              {' · '}{elapsed === '0m' ? 'Just now' : `${elapsed} ago`}
                            </div>
                          </div>
                          <div className="req-list-right">
                            <span className="req-ticket-status is-pending req-list-status">
                              <span className="req-ticket-dot" aria-hidden="true" />
                              Pending
                            </span>
                            {decliningReqId === req.id ? (
                              <div className="req-decline-confirm">
                                <button
                                  type="button"
                                  className="req-row-btn is-danger"
                                  disabled={busy}
                                  onClick={() => void handleDeclineBooking(req)}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="req-row-btn is-outline"
                                  onClick={() => setDecliningReqId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="req-row-actions">
                                <button
                                  type="button"
                                  className="req-row-btn is-outline"
                                  disabled={busy}
                                  onClick={() => setDecliningReqId(req.id)}
                                >
                                  Decline
                                </button>
                                <button
                                  type="button"
                                  className="req-row-btn is-primary"
                                  disabled={busy}
                                  onClick={() => void handleAcceptBooking(req)}
                                >
                                  Accept
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {hiddenCount > 0 && (
                      <button type="button" className="req-list-foot" onClick={openQueue}>
                        View {hiddenCount} more {hiddenCount === 1 ? 'request' : 'requests'} in Floor
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })()}

          {/* Overdue Delivery Alert Banner */}
          {isStaff && overdueJobs.length > 0 && (
            <section className="overdue-banner" role="alert">
              <div className="overdue-banner-lead">
                <div className="overdue-banner-icon" aria-hidden="true">
                  <AlertTriangle size={17} />
                </div>
                <div>
                  <strong>
                    {overdueJobs.length === 1
                      ? '1 bike is past its delivery time'
                      : `${overdueJobs.length} bikes are past their delivery time`}
                  </strong>
                  <small>Notify customer or extend the ETA below.</small>
                </div>
              </div>
              <div className="overdue-banner-actions">
                {notifPermission === 'default' && (
                  <button type="button" className="overdue-action-btn" onClick={() => void handleEnableAlerts()}>
                    Enable Alerts
                  </button>
                )}
                <button
                  type="button"
                  className="overdue-action-btn solid"
                  onClick={() => setFloorFilter(floorFilter === 'OVERDUE' ? 'ALL' : 'OVERDUE')}
                >
                  {floorFilter === 'OVERDUE' ? 'Show All' : 'View Overdue'}
                </button>
              </div>
            </section>
          )}

          {/* Search Pill */}
          <div className="pill-input-wrap">
            <Search size={18} className="search-icon" />
            <input
              className="pill-input search-pill"
              placeholder="Search plate, phone, bike or complaint..."
              value={searchHome}
              onChange={(e) => setSearchHome(e.target.value)}
            />
          </div>

          {/* Carbon Black Shop Floor Hero Card */}
          <section className="shop-hero-card" aria-label="Shop Floor summary">
            <div className="shop-hero-top">
              <div>
                <div className="shop-hero-date">
                  {dayName.toUpperCase()} · {dayNum} {monthShort.toUpperCase()}
                </div>
                <h2 className="shop-hero-title">Shop Floor</h2>
              </div>
              {isStaff && (
                <button type="button" className="shop-checkin-pill" onClick={() => setTab('intake')}>
                  <Plus size={16} strokeWidth={2.8} />
                  Check In
                </button>
              )}
            </div>

            {isStaff && (
              <>
                <div className="shop-hero-divider" />
                <div className="shop-hero-stats">
                  <div className="hero-stat-box">
                    <span className="hero-stat-val accent">{summary?.inCustody ?? 0}</span>
                    <span className="hero-stat-lbl">Custody</span>
                  </div>
                  <div className="hero-stat-box">
                    <span className="hero-stat-val">{summary?.waiting ?? 0}</span>
                    <span className="hero-stat-lbl">Waiting</span>
                  </div>
                  <div className="hero-stat-box">
                    <span className="hero-stat-val">{summary?.ready ?? 0}</span>
                    <span className="hero-stat-lbl">Ready</span>
                  </div>
                  <div className="hero-stat-box">
                    <span className={`hero-stat-val ${(summary?.overdue ?? 0) > 0 ? 'alert' : ''}`}>
                      {summary?.overdue ?? 0}
                    </span>
                    <span className="hero-stat-lbl">Overdue</span>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Compact Horizontal Job-Type Pills (+ Always-Visible Requests Pill) */}
          <section className="filter-pill-row" aria-label="Job categories">
            {JOB_TYPE_PILLS.map(({ key, label, icon: Icon, iconColor }) => {
              const count = key === 'ALL' ? (activeCounts.ALL ?? 0) : (activeCounts[key] ?? 0);
              const isActive = selectedJobType === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={`filter-pill-btn ${isActive ? 'active' : ''}`}
                  onClick={() => setSelectedJobType(key)}
                >
                  <Icon size={16} color={isActive ? '#ff7a1a' : iconColor} strokeWidth={2.2} />
                  <span>{label}</span>
                  {count > 0 && <span className="pill-count">{count}</span>}
                </button>
              );
            })}
            {isStaff && (
              <button
                type="button"
                className={`filter-pill-btn ${newRequests.length > 0 ? 'has-new-req' : ''}`}
                onClick={() => {
                  setFloorFilter('REQUESTS');
                  setTab('floor');
                }}
              >
                {newRequests.length > 0 ? (
                  <span className="req-pill-dot" aria-hidden="true" />
                ) : (
                  <Inbox size={15} color="#b34700" strokeWidth={2.2} />
                )}
                <span>Requests</span>
                <span className="pill-count">{requests.length}</span>
              </button>
            )}
          </section>

          {/* Active Bikes Section */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="section-head">
              <h2>Active Bikes</h2>
              <button type="button" className="section-link" onClick={() => setTab('floor')}>
                Open Floor
                <ChevronRight size={15} />
              </button>
            </div>

            {homeJobs.length === 0 ? (
              <div className="empty-bikes-card">
                <div className="empty-icon-circle">
                  <Bike size={26} strokeWidth={2.1} />
                </div>
                <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: 14, fontWeight: 500 }}>
                  No bikes in this list right now.
                </p>
                {isStaff && (
                  <button type="button" className="receive-top-btn" style={{ height: 44, padding: '0 22px' }} onClick={() => setTab('intake')}>
                    <Plus size={16} /> Check In Bike
                  </button>
                )}
              </div>
            ) : (
              <div className="jobs-list">
                {homeJobs.map((job) => (
                  <article key={job.id} className="card job-card" onClick={() => setSelectedJob(job)}>
                    <div className="job-top">
                      <div className="job-avatar">{(job.vehicleBrand ?? 'MP').slice(0, 3).toUpperCase()}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <h3 className="job-title">{job.vehicleLabel ?? 'Bike'} · {job.plateNumber ?? job.jobCode}</h3>
                        <div className="job-sub">{job.customerName} — {job.title}</div>
                        <div className="job-status-line">
                          <CheckCircle2 size={13} />
                          {job.status.replace(/_/g, ' ')}
                          {Number(job.totalAmount) > 0 && ` · ${currency}${Number(job.totalAmount).toFixed(0)}`}
                        </div>
                      </div>
                      <ChevronRight size={18} color="var(--ink-soft)" />
                    </div>
                    <div className="job-footer-grid">
                      <div className="job-foot-cell">
                        <div className="job-foot-icon"><Calendar size={14} /></div>
                        <div>
                          <div className="job-foot-lbl">Check-in</div>
                          <div className="job-foot-val">{formatShortDate(job.receivedAt)}</div>
                        </div>
                      </div>
                      <div className="job-foot-cell">
                        <div className="job-foot-icon"><Clock size={14} /></div>
                        <div>
                          <div className="job-foot-lbl">Custody</div>
                          <div className="job-foot-val mono">{formatElapsedShort(job.receivedAt)}</div>
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      ) : tab === 'floor' ? (
        <>
          {/* Dark Today On Floor Hero Card (Mockup #1) */}
          {isStaff && (
            <section className="shop-hero-card" aria-label="Today on floor">
              <div className="shop-hero-top">
                <div>
                  <div className="shop-hero-date">TODAY ON FLOOR</div>
                  <h2 className="shop-hero-title">{floorCounts.all} {floorCounts.all === 1 ? 'Bike' : 'Bikes'}</h2>
                </div>
                <div className="floor-running-bill">
                  <div className="shop-hero-date">RUNNING BILL</div>
                  <div className="floor-running-val">
                    {currency}{runningFloorBill.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                </div>
              </div>

              <div className="floor-hero-stats-3">
                <div className="hero-stat-box">
                  <span className="hero-stat-val">{floorCounts.bay}</span>
                  <span className="hero-stat-lbl">In Bay</span>
                </div>
                <div className="hero-stat-box">
                  <span className="hero-stat-val">{floorCounts.waitingParts}</span>
                  <span className="hero-stat-lbl">Parts</span>
                </div>
                <div className="hero-stat-box">
                  <span className="hero-stat-val accent">{floorCounts.ready}</span>
                  <span className="hero-stat-lbl">Ready</span>
                </div>
              </div>
            </section>
          )}

          {/* Overdue Delivery Alert Banner */}
          {isStaff && overdueJobs.length > 0 && (
            <section className="overdue-banner" role="alert">
              <div className="overdue-banner-lead">
                <div className="overdue-banner-icon" aria-hidden="true">
                  <AlertTriangle size={17} />
                </div>
                <div>
                  <strong>
                    {overdueJobs.length === 1
                      ? '1 bike is past its delivery time'
                      : `${overdueJobs.length} bikes are past their delivery time`}
                  </strong>
                  <small>Notify customer or extend the ETA below.</small>
                </div>
              </div>
              <div className="overdue-banner-actions">
                {notifPermission === 'default' && (
                  <button type="button" className="overdue-action-btn" onClick={() => void handleEnableAlerts()}>
                    Enable Alerts
                  </button>
                )}
                <button
                  type="button"
                  className="overdue-action-btn solid"
                  onClick={() => setFloorFilter(floorFilter === 'OVERDUE' ? 'ALL' : 'OVERDUE')}
                >
                  {floorFilter === 'OVERDUE' ? 'Show All' : 'View Overdue'}
                </button>
              </div>
            </section>
          )}

          {/* Search Pill */}
          <div className="pill-input-wrap">
            <Search size={18} className="search-icon" />
            <input
              className="pill-input search-pill"
              placeholder="Search plate, bike, or customer..."
              value={searchHome}
              onChange={(e) => setSearchHome(e.target.value)}
            />
          </div>

          {/* Filter Pills (Mockup #1) */}
          <section className="filter-pill-row" aria-label="Floor status filter">
            {([
              ['ALL', `All (${floorCounts.all})`],
              ...(isStaff ? [['REQUESTS', `Requests (${requests.length})`] as const] : []),
              ...(floorCounts.overdue > 0 ? [['OVERDUE', `Overdue (${floorCounts.overdue})`] as const] : []),
              ['BAY', 'In Bay'],
              ['PARTS', 'Waiting Parts'],
              ['READY', 'Ready'],
              ['DONE', 'Delivered'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`filter-pill-btn ${key === 'OVERDUE' ? 'is-overdue-pill' : ''} ${key === 'REQUESTS' && newRequests.length > 0 ? 'has-new-req' : ''} ${floorFilter === key ? 'active' : ''}`}
                onClick={() => setFloorFilter(key)}
              >
                {key === 'REQUESTS' && newRequests.length > 0 && <span className="req-pill-dot" aria-hidden="true" />}
                {label}
              </button>
            ))}
          </section>

          {/* Requests Queue OR Normal Job Cards */}
          {floorFilter === 'REQUESTS' ? (
            requests.length === 0 ? (
              <div className="empty-bikes-card">
                <div className="empty-icon-circle">
                  <Calendar size={24} strokeWidth={2.1} />
                </div>
                <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: 14, fontWeight: 500 }}>
                  No pending customer booking requests right now.
                </p>
              </div>
            ) : (
              <div className="req-sections">
                {newRequests.length > 0 && (
                  <div className="req-group">
                    <div className="req-group-head">
                      <span>New Requests ({newRequests.length})</span>
                    </div>
                    <div className="jobs-list">
                      {newRequests.map((req) => (
                        <article key={req.id} className="floor-job-card req-card-new">
                          <div className="floor-job-head">
                            <div>
                              <h3 className="floor-job-bike">{req.bikeLabel}</h3>
                              <div className="floor-job-plate mono">
                                {req.requestCode}{req.plateNumber ? ` · ${req.plateNumber}` : ''}
                              </div>
                            </div>
                            <span className="req-ticket-status is-pending">
                              <span className="req-ticket-dot" aria-hidden="true" />
                              Pending
                            </span>
                          </div>
                          {(req.existingCustomer || req.modelInCatalog === false) && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {req.existingCustomer && (
                                <span className="req-tag-returning">
                                  Returning: {req.existingCustomer.customerName}
                                  {req.existingCustomer.visitCount > 0
                                    ? ` · ${req.existingCustomer.visitCount} prior ${req.existingCustomer.visitCount === 1 ? 'visit' : 'visits'}`
                                    : ''}
                                </span>
                              )}
                              {req.modelInCatalog === false && (
                                <span className="req-tag-custom">Custom model (not in catalog)</span>
                              )}
                            </div>
                          )}
                          <div className="floor-job-desc">
                            <strong>{req.customerName}</strong> · {req.customerPhone}
                          </div>
                          <div className="req-complaint-box">{req.complaints}</div>
                          {req.packageName && (
                            <span className="badge badge-muted" style={{ alignSelf: 'flex-start' }}>
                              Package: {req.packageName}
                            </span>
                          )}
                          <div className="floor-job-eta" style={{ marginTop: 2 }}>
                            <Clock size={13} />
                            Arrival:{' '}
                            {new Date(req.expectedArrivalAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                            })}
                            {req.arrivalSlot ? ` · ${req.arrivalSlot}` : ''}
                          </div>
                          <div className="floor-job-foot">
                            <div className="floor-job-actions" style={{ width: '100%', justifyContent: 'space-between' }}>
                              <div style={{ display: 'flex', gap: 6 }}>
                                <button
                                  type="button"
                                  className="wa-square-btn"
                                  aria-label={`WhatsApp ${req.customerName}`}
                                  onClick={() => void handleRequestWhatsapp(req)}
                                >
                                  <MessageCircle size={17} />
                                </button>
                                {decliningReqId === req.id ? (
                                  <div className="req-decline-confirm">
                                    <button
                                      type="button"
                                      className="btn-danger"
                                      style={{ height: 34, padding: '0 10px', fontSize: 12, background: 'var(--danger)', color: '#fff', border: 'none' }}
                                      disabled={busy}
                                      onClick={() => void handleDeclineBooking(req)}
                                    >
                                      Confirm Decline
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-ghost"
                                      style={{ height: 34, padding: '0 10px', fontSize: 12 }}
                                      onClick={() => setDecliningReqId(null)}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn-ghost"
                                    style={{ height: 38, fontSize: 12 }}
                                    disabled={busy}
                                    onClick={() => setDecliningReqId(req.id)}
                                  >
                                    Decline
                                  </button>
                                )}
                              </div>
                              <button
                                type="button"
                                className="open-job-btn"
                                style={{ background: 'var(--carbon)', color: '#fff' }}
                                disabled={busy}
                                onClick={() => void handleAcceptBooking(req)}
                              >
                                Accept Booking
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {acceptedRequests.length > 0 && (
                  <div className="req-group">
                    <div className="req-group-head">
                      <span>Accepted — Awaiting Arrival ({acceptedRequests.length})</span>
                    </div>
                    <div className="jobs-list">
                      {acceptedRequests.map((req) => (
                        <article key={req.id} className="floor-job-card req-card-accepted">
                          <div className="floor-job-head">
                            <div>
                              <h3 className="floor-job-bike">{req.bikeLabel}</h3>
                              <div className="floor-job-plate mono">
                                {req.requestCode}{req.plateNumber ? ` · ${req.plateNumber}` : ''}
                              </div>
                            </div>
                            <span className="status-dot-pill is-req-accepted">
                              <span className="s-dot" />
                              Awaiting Bike
                            </span>
                          </div>
                          {(req.existingCustomer || req.modelInCatalog === false) && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {req.existingCustomer && (
                                <span className="req-tag-returning">
                                  Returning: {req.existingCustomer.customerName}
                                  {req.existingCustomer.visitCount > 0
                                    ? ` · ${req.existingCustomer.visitCount} prior ${req.existingCustomer.visitCount === 1 ? 'visit' : 'visits'}`
                                    : ''}
                                </span>
                              )}
                              {req.modelInCatalog === false && (
                                <span className="req-tag-custom">Custom model (not in catalog)</span>
                              )}
                            </div>
                          )}
                          <div className="floor-job-desc">
                            <strong>{req.customerName}</strong> · {req.customerPhone}
                          </div>
                          <div className="req-complaint-box">{req.complaints}</div>
                          <div className="floor-job-eta">
                            <Calendar size={13} />
                            Expected:{' '}
                            {new Date(req.expectedArrivalAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                            })}
                            {req.arrivalSlot ? ` · ${req.arrivalSlot}` : ''}
                          </div>
                          <div className="floor-job-foot">
                            <div className="floor-job-actions" style={{ width: '100%', justifyContent: 'space-between' }}>
                              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                <button
                                  type="button"
                                  className="wa-square-btn"
                                  aria-label={`WhatsApp ${req.customerName}`}
                                  onClick={() => void handleRequestWhatsapp(req)}
                                >
                                  <MessageCircle size={17} />
                                </button>
                                {decliningReqId === req.id ? (
                                  <div className="req-decline-confirm">
                                    <button
                                      type="button"
                                      className="btn-danger"
                                      style={{ height: 34, padding: '0 10px', fontSize: 12, background: 'var(--danger)', color: '#fff', border: 'none' }}
                                      disabled={busy}
                                      onClick={() => void handleDeclineBooking(req)}
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-ghost"
                                      style={{ height: 34, padding: '0 10px', fontSize: 12 }}
                                      onClick={() => setDecliningReqId(null)}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn-ghost"
                                    style={{ height: 38, fontSize: 12 }}
                                    disabled={busy}
                                    onClick={() => setDecliningReqId(req.id)}
                                  >
                                    Decline
                                  </button>
                                )}
                              </div>
                              <button
                                type="button"
                                className="open-job-btn"
                                style={{ background: 'var(--carbon)', color: '#fff' }}
                                disabled={busy}
                                onClick={() => setArrivingRequest(req)}
                              >
                                <CheckCircle2 size={14} />
                                Bike Arrived
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          ) : visibleJobs.length === 0 ? (
            <div className="empty-bikes-card">
              <div className="empty-icon-circle">
                <Bike size={26} strokeWidth={2.1} />
              </div>
              <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: 14, fontWeight: 500 }}>
                No bikes in this view right now.
              </p>
              {isStaff && (
                <button type="button" className="receive-top-btn" style={{ height: 44, padding: '0 22px' }} onClick={() => setTab('intake')}>
                  <Plus size={16} /> Receive a Bike
                </button>
              )}
            </div>
          ) : (
            <div className="jobs-list">
              {visibleJobs.map((job) => {
                const meta = floorStatusMeta(job.status);
                const overdueMins = getOverdueMinutes(job);
                const isOverdue = overdueMins > 0;
                const isExtending = extendingJobId === job.id;
                const baseMs = Math.max(Date.now(), job.promisedAt ? new Date(job.promisedAt).getTime() : Date.now());
                return (
                  <article key={job.id} className={`floor-job-card ${isOverdue ? 'is-overdue' : ''}`}>
                    <div className="floor-job-head">
                      <div>
                        <h3 className="floor-job-bike">{job.vehicleLabel ?? 'Bike'}</h3>
                        <div className="floor-job-plate">{job.plateNumber ?? job.jobCode}</div>
                      </div>
                      <span className={`status-dot-pill ${meta.cls}`}>
                        <span className="s-dot" />
                        {meta.label}
                      </span>
                    </div>

                    <div className="floor-job-desc">
                      {job.title} · {job.customerName}
                    </div>

                    <div className="floor-job-foot">
                      <div className="floor-job-meta-left">
                        {isOverdue ? (
                          <button
                            type="button"
                            className="overdue-chip-btn"
                            onClick={() => setExtendingJobId(isExtending ? null : job.id)}
                          >
                            <AlertTriangle size={12} />
                            Overdue {formatOverdueDuration(overdueMins)} · Extend
                          </button>
                        ) : (
                          <span className="floor-job-eta">
                            {job.status === 'READY' || job.status === 'DELIVERED' ? (
                              <CheckCircle2 size={13} color="#16a34a" />
                            ) : (
                              <Clock size={13} />
                            )}
                            {formatEtaTime(job.deliveredAt ?? job.promisedAt, job.status)}
                          </span>
                        )}
                        <span className="floor-job-price">
                          {currency}{Number(job.totalAmount ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        </span>
                      </div>

                      <div className="floor-job-actions">
                        {isStaff && (
                          <button
                            type="button"
                            className="wa-square-btn"
                            aria-label={`Send WhatsApp to ${job.customerName}`}
                            onClick={() => handleQuickWhatsapp(job)}
                          >
                            <MessageCircle size={17} />
                          </button>
                        )}
                        <button type="button" className="open-job-btn" onClick={() => setSelectedJob(job)}>
                          Open Job
                        </button>
                      </div>
                    </div>

                    {isStaff && isExtending && (
                      <div className="overdue-extend-drawer">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--ink)' }}>
                            Extend Delivery Time
                          </span>
                          <button
                            type="button"
                            className="btn-ghost"
                            style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                            onClick={() => setExtendingJobId(null)}
                          >
                            Close
                          </button>
                        </div>
                        <div className="overdue-extend-chips">
                          <button type="button" className="overdue-extend-pill" disabled={busy} onClick={() => void handleQuickExtendEta(job, new Date(baseMs + 30 * 60000).toISOString())}>
                            +30m
                          </button>
                          <button type="button" className="overdue-extend-pill" disabled={busy} onClick={() => void handleQuickExtendEta(job, new Date(baseMs + 60 * 60000).toISOString())}>
                            +1 hr
                          </button>
                          <button type="button" className="overdue-extend-pill" disabled={busy} onClick={() => void handleQuickExtendEta(job, new Date(baseMs + 120 * 60000).toISOString())}>
                            +2 hrs
                          </button>
                          <button type="button" className="overdue-extend-pill" disabled={busy} onClick={() => void handleQuickExtendEta(job, tomorrowAt11AmIso())}>
                            Tomorrow 11 AM
                          </button>
                          <button type="button" className="overdue-extend-pill" onClick={() => { setExtendingJobId(null); setSelectedJob(job); }}>
                            Custom…
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : tab === 'intake' ? (
        <IntakeView
          token={session.accessToken}
          bikeModels={bikeModels}
          parts={parts}
          packages={packages}
          currency={currency}
          mechanics={mechanics}
          isAdmin={isAdmin}
          busy={busy}
          onBack={() => setTab('floor')}
          onModelAdded={(created) => {
            setBikeModels((prev) =>
              prev.some((m) => m.id === created.id)
                ? prev
                : [...prev, created].sort((a, b) => a.modelName.localeCompare(b.modelName))
            );
            setNotice(`Saved ${created.brand} ${created.modelName} to models`);
          }}
          onMechanicsChanged={setMechanics}
          onSubmitIntake={handleIntakeSubmit}
        />
      ) : tab === 'catalog' ? (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Carbon Black Parts & Rates Hero Card */}
          <section className="shop-hero-card" aria-label="Parts and rates summary">
            <div className="shop-hero-top">
              <div>
                <div className="shop-hero-date">
                  {parts.length} ITEMS · {packages.length} PACKAGES
                </div>
                <h2 className="shop-hero-title">Parts &amp; Rates</h2>
              </div>
              {isAdmin && catalogView !== 'audit' && (
                <button
                  type="button"
                  className="shop-checkin-pill"
                  onClick={() => (catalogView === 'packages' ? setShowAddPkgModal(true) : setShowAddPartModal(true))}
                >
                  <Plus size={16} strokeWidth={2.8} />
                  {catalogView === 'packages' ? 'Add Package' : 'Add Part'}
                </button>
              )}
            </div>

            <div className="parts-hero-tabs">
              <button
                type="button"
                className={`parts-hero-tab ${catalogView === 'parts' ? 'active' : ''}`}
                onClick={() => setCatalogView('parts')}
              >
                Parts ({parts.length})
              </button>
              <button
                type="button"
                className={`parts-hero-tab ${catalogView === 'packages' ? 'active' : ''}`}
                onClick={() => setCatalogView('packages')}
              >
                Packages ({packages.length})
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className={`parts-hero-tab ${catalogView === 'audit' ? 'active' : ''}`}
                  onClick={() => setCatalogView('audit')}
                >
                  Price Log ({auditLogs.length})
                </button>
              )}
            </div>
          </section>

          {catalogView === 'parts' ? (
            <>
              <div className="pill-input-wrap">
                <Search size={17} className="search-icon" />
                <input className="pill-input search-pill" placeholder="Search oil, brake pads, sprocket..." value={catQuery} onChange={(e) => setCatQuery(e.target.value)} />
              </div>

              <div className="filter-pill-row">
                {['ALL', ...dynamicBrands, 'UNIVERSAL'].map((b) => (
                  <button key={b} type="button" className={`filter-pill-btn ${catBrand === b ? 'active' : ''}`} style={{ height: 38 }} onClick={() => setCatBrand(b)}>
                    {b === 'ALL' ? 'All Brands' : b === 'UNIVERSAL' ? 'Universal' : b}
                  </button>
                ))}
              </div>

              {visibleParts.length === 0 ? (
                <div className="empty-bikes-card" style={{ padding: 28 }}>
                  <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: 13 }}>No parts match your filter.</p>
                </div>
              ) : (
                <div className="parts-grid">
                  {visibleParts.map((part) => {
                    const cat = part.category.toUpperCase();
                    const Icon = cat === 'OIL' ? Droplets : cat === 'CONSUMABLE' ? Package : Cog;
                    const isEditing = editingPartId === part.id;
                    return (
                      <article key={part.id} className="part-card" style={{ border: '1px solid var(--border)', boxShadow: 'none' }}>
                        <div className="part-card-main">
                          <div className="part-cat-icon" style={{ background: 'var(--tile)', color: 'var(--ink)' }}>
                            <Icon size={20} strokeWidth={2} />
                          </div>
                          <div className="part-info">
                            <div className="part-name">{part.name}</div>
                            <div className="part-tags">
                              <span className="part-brand-tag">{part.brand}</span>
                              <span style={{ fontSize: 11, color: 'var(--ink-muted)', fontWeight: 600 }}>
                                {part.bikeModelName ?? (cat === 'OIL' ? 'Engine Oil' : cat === 'PART' ? 'Spare Part' : cat.charAt(0) + cat.slice(1).toLowerCase())}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="part-card-foot">
                          <span className="part-price-big">
                            {currency}{Number(part.defaultPrice).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                          </span>
                          {isAdmin && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <button
                                type="button"
                                className="btn-ghost"
                                style={{ height: 34, padding: '0 12px', fontSize: 12, borderRadius: 999 }}
                                aria-label={`Edit details for ${part.name}`}
                                onClick={() => openFullEditPart(part)}
                              >
                                <Pencil size={12} />
                                Edit
                              </button>
                              <button
                                type="button"
                                className="edit-rate-pill"
                                onClick={() => {
                                  if (isEditing) setEditingPartId(null);
                                  else {
                                    setEditingPartId(part.id);
                                    setEditingPrice(String(part.defaultPrice));
                                  }
                                }}
                              >
                                <Pencil size={13} />
                                {isEditing ? 'Close' : 'Edit Rate'}
                              </button>
                            </div>
                          )}
                        </div>

                        {isAdmin && isEditing && (
                          <div className="part-edit-drawer">
                            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)' }}>
                              Update master catalog rate ({currency})
                            </div>
                            <div className="part-edit-row">
                              <input
                                className="pill-input mono"
                                type="number"
                                autoFocus
                                style={{ height: 40, background: '#fff', flex: 1 }}
                                value={editingPrice}
                                onChange={(e) => setEditingPrice(e.target.value)}
                              />
                              <button type="button" className="btn-carbon" style={{ height: 40, padding: '0 18px' }} disabled={busy} onClick={() => handleSavePartPrice(part.id)}>
                                Save
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              {showAddPartModal && (
                <div className="modal-backdrop" onClick={() => setShowAddPartModal(false)}>
                  <form className="detail-sheet" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()} onSubmit={handleAddCatalogPart}>
                    <div className="detail-scroll">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>Add Part</h3>
                        <button type="button" className="circle-btn" style={{ width: 36, height: 36 }} onClick={() => setShowAddPartModal(false)}>
                          <X size={16} />
                        </button>
                      </div>
                      <div className="field-group">
                        <label>Brand</label>
                        <div className="chip-row">
                          {['UNIVERSAL', ...dynamicBrands].map((b) => (
                            <button key={b} type="button" className={`chip ${newPartBrand === b ? 'active' : ''}`} onClick={() => setNewPartBrand(b)}>
                              {b === 'UNIVERSAL' ? 'Universal' : b}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="field-group">
                        <label>Part Name</label>
                        <input className="pill-input" placeholder="e.g., Brake Pad Set, Air Filter" value={newPartName} onChange={(e) => setNewPartName(e.target.value)} required />
                      </div>
                      <div className="field-group">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <label>Category</label>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ height: 26, padding: '0 10px', fontSize: 11 }}
                              onClick={() => {
                                setManagingCategories((v) => !v);
                                setAddingPartCategory(false);
                              }}
                            >
                              {managingCategories ? 'Done' : 'Manage'}
                            </button>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ height: 26, padding: '0 10px', fontSize: 11 }}
                              onClick={() => {
                                setAddingPartCategory((v) => !v);
                                setManagingCategories(false);
                              }}
                            >
                              {addingPartCategory ? 'Cancel' : (
                                <>
                                  <Plus size={12} /> Add
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                        {addingPartCategory && (
                          <div className="check-add-row">
                            <input
                              className="pill-input"
                              autoFocus
                              style={{ height: 38 }}
                              placeholder="e.g., Electrical, Tyre, Filter..."
                              value={newCategoryInput}
                              onChange={(e) => setNewCategoryInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddPartCategory();
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="check-add-btn"
                              style={{ height: 38, padding: '0 14px', fontSize: 12 }}
                              disabled={!newCategoryInput.trim()}
                              onClick={handleAddPartCategory}
                            >
                              Add
                            </button>
                          </div>
                        )}
                        {managingCategories && (
                          <div className="part-edit-drawer" style={{ gap: 6 }}>
                            {dynamicCategories.map((c) => (
                              <div key={c} className="check-note-row" style={{ background: '#fff', padding: '6px 10px' }}>
                                {editingCatName === c ? (
                                  <div className="check-add-row" style={{ width: '100%' }}>
                                    <input
                                      className="pill-input"
                                      style={{ height: 34, fontSize: 12 }}
                                      autoFocus
                                      value={editingCatDraft}
                                      onChange={(e) => setEditingCatDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          void handleRenameCategory(c);
                                        }
                                      }}
                                    />
                                    <button type="button" className="btn-carbon" style={{ height: 34, padding: '0 12px', fontSize: 11 }} disabled={busy} onClick={() => void handleRenameCategory(c)}>
                                      Save
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <span style={{ fontSize: 12, fontWeight: 700 }}>
                                      {c.charAt(0) + c.slice(1).toLowerCase()}
                                    </span>
                                    <div style={{ display: 'flex', gap: 4 }}>
                                      <button
                                        type="button"
                                        className="icon-btn"
                                        style={{ width: 28, height: 28, borderRadius: 8 }}
                                        aria-label={`Edit ${c}`}
                                        onClick={() => {
                                          setEditingCatName(c);
                                          setEditingCatDraft(c.charAt(0) + c.slice(1).toLowerCase());
                                        }}
                                      >
                                        <Pencil size={12} />
                                      </button>
                                      {c !== 'PART' && (
                                        <button
                                          type="button"
                                          className="icon-btn"
                                          style={{ width: 28, height: 28, borderRadius: 8 }}
                                          aria-label={`Delete ${c}`}
                                          disabled={busy}
                                          onClick={() => void handleDeleteCategory(c)}
                                        >
                                          <Trash2 size={12} />
                                        </button>
                                      )}
                                    </div>
                                  </>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        <select className="pill-select" value={newPartCategory} onChange={(e) => setNewPartCategory(e.target.value)}>
                          {dynamicCategories.map((c) => (
                            <option key={c} value={c}>
                              {c.charAt(0) + c.slice(1).toLowerCase()}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field-group">
                        <label>Rate ({currency})</label>
                        <input className="pill-input mono" type="number" placeholder="450" value={newPartPrice} onChange={(e) => setNewPartPrice(e.target.value)} required />
                      </div>
                    </div>
                    <div className="sticky-detail-bar">
                      <button type="submit" className="btn-primary" style={{ flex: 1 }} disabled={busy}>
                        <Plus size={16} /> Save to Catalog
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {editingFullPart && (
                <div className="modal-backdrop" onClick={() => !busy && setEditingFullPart(null)}>
                  <form className="detail-sheet" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()} onSubmit={handleSaveFullPart}>
                    <div className="detail-scroll">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>Edit Part</h3>
                        <button type="button" className="circle-btn" style={{ width: 36, height: 36 }} onClick={() => setEditingFullPart(null)} aria-label="Close">
                          <X size={16} />
                        </button>
                      </div>

                      <div className="field-group">
                        <label>Brand</label>
                        <div className="chip-row">
                          {['UNIVERSAL', ...dynamicBrands].map((b) => (
                            <button
                              key={b}
                              type="button"
                              className={`chip ${!editFullBrandCustom.trim() && editFullBrand.toLowerCase() === b.toLowerCase() ? 'active' : ''}`}
                              onClick={() => {
                                setEditFullBrand(b);
                                setEditFullBrandCustom('');
                                if (b === 'UNIVERSAL') setEditFullModelId('');
                              }}
                            >
                              {b === 'UNIVERSAL' ? 'Universal' : b}
                            </button>
                          ))}
                        </div>
                        <input
                          className="pill-input"
                          style={{ marginTop: 4 }}
                          placeholder="Or type another brand (optional)"
                          value={editFullBrandCustom}
                          onChange={(e) => setEditFullBrandCustom(e.target.value)}
                        />
                      </div>

                      <div className="field-group">
                        <label>Part Name</label>
                        <input
                          className="pill-input"
                          placeholder="Part name"
                          value={editFullName}
                          onChange={(e) => setEditFullName(e.target.value)}
                          required
                        />
                      </div>

                      <div className="field-group">
                        <label>Category</label>
                        <select className="pill-select" value={editFullCategory} onChange={(e) => setEditFullCategory(e.target.value)}>
                          {Array.from(new Set([...dynamicCategories, editFullCategory])).map((c) => (
                            <option key={c} value={c}>
                              {c.charAt(0) + c.slice(1).toLowerCase()}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="field-group">
                        <label>Bike Model (Optional)</label>
                        <select className="pill-select" value={editFullModelId} onChange={(e) => setEditFullModelId(e.target.value)}>
                          <option value="">All models / General</option>
                          {bikeModels
                            .filter((m) => {
                              const activeBrand = (editFullBrandCustom.trim() || editFullBrand).toLowerCase();
                              return activeBrand === 'universal' || m.brand.toLowerCase() === activeBrand;
                            })
                            .map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.brand} {m.modelName}
                              </option>
                            ))}
                        </select>
                      </div>

                      <div className="field-group">
                        <label>Rate ({currency})</label>
                        <input
                          className="pill-input mono"
                          type="number"
                          min="0"
                          step="1"
                          inputMode="numeric"
                          value={editFullPrice}
                          onChange={(e) => setEditFullPrice(e.target.value)}
                          required
                        />
                      </div>

                      <div style={{ paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                        {!confirmDeletePart ? (
                          <button
                            type="button"
                            className="btn-ghost"
                            style={{ width: '100%', color: 'var(--danger)', borderColor: '#fecaca', background: 'var(--danger-bg)' }}
                            onClick={() => setConfirmDeletePart(true)}
                          >
                            <Trash2 size={14} /> Delete Part from Catalog
                          </button>
                        ) : (
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--danger)', flex: 1 }}>
                              Remove this part?
                            </span>
                            <button type="button" className="btn-ghost" style={{ height: 34, fontSize: 12 }} onClick={() => setConfirmDeletePart(false)}>
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn-carbon"
                              style={{ height: 34, fontSize: 12, background: 'var(--danger)', padding: '0 14px' }}
                              disabled={busy}
                              onClick={() => void handleDeleteFullPart()}
                            >
                              Confirm Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="sticky-detail-bar">
                      <button type="button" className="btn-ghost" style={{ height: 48, padding: '0 18px' }} disabled={busy} onClick={() => setEditingFullPart(null)}>
                        Cancel
                      </button>
                      <button type="submit" className="btn-primary" style={{ flex: 1 }} disabled={busy}>
                        Save Changes
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </>
          ) : catalogView === 'packages' ? (
            <>
              <div className="parts-grid">
                {packages.map((pkg) => (
                  <div key={pkg.id} className="part-card" style={{ padding: 18, border: '1px solid var(--border)', boxShadow: 'none' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span className="badge badge-teal">{pkg.brand}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="part-price-big">{currency}{Number(pkg.totalPrice).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                        {isAdmin && (
                          <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} aria-label={`Delete ${pkg.name}`} onClick={() => void handleDeletePackage(pkg.id, pkg.name)}>
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 16, fontWeight: 800 }}>{pkg.name}</div>
                      {pkg.description && <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 3 }}>{pkg.description}</div>}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--border)', paddingTop: 10, fontSize: 12 }}>
                      {pkg.items.map((item) => (
                        <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--ink-muted)' }}>{item.label}</span>
                          <span className="mono" style={{ fontWeight: 700 }}>{currency}{Number(item.unitPrice).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {showAddPkgModal && (
                <AddPackageModal
                  token={session.accessToken}
                  parts={parts}
                  brands={dynamicBrands}
                  currency={currency}
                  onClose={() => setShowAddPkgModal(false)}
                  onCreated={(created) => {
                    setPackages((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
                    setShowAddPkgModal(false);
                    setNotice(`Created package ${created.name}`);
                  }}
                />
              )}
            </>
          ) : (
            <div className="parts-grid">
              {auditLogs.length === 0 ? (
                <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 13 }}>
                  No inline price edits recorded yet.
                </div>
              ) : (
                auditLogs.map((a) => (
                  <div key={a.id} className="part-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <div className="part-name">{a.partLabel}</div>
                        <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 3 }}>{a.changedByName}</div>
                      </div>
                      <span className={`badge ${a.updatedCatalog ? 'badge-teal' : 'badge-muted'}`}>
                        {a.updatedCatalog ? 'Catalog' : 'Job only'}
                      </span>
                    </div>
                    <div className="part-card-foot">
                      <span className="mono" style={{ fontSize: 14, color: 'var(--ink-muted)', textDecoration: 'line-through' }}>
                        {currency}{Number(a.oldPrice).toFixed(0)}
                      </span>
                      <span className="part-price-big" style={{ color: 'var(--teal-dark)' }}>
                        → {currency}{Number(a.newPrice).toFixed(0)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      ) : (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Unified Carbon Black Profile & Workshop Hero Card */}
          <section className="shop-hero-card" aria-label="Profile and shop controls">
            <div className="shop-hero-top">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 999,
                    background: 'var(--orange-bright)',
                    color: '#141414',
                    fontWeight: 800,
                    fontSize: 19,
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  {firstName.slice(0, 1).toUpperCase()}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="shop-hero-date" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>{settings?.shopName ?? 'Moto Planet'}</span>
                    <span>·</span>
                    <span style={{ color: 'var(--orange-bright)' }}>{session.user.role}</span>
                  </div>
                  <h2 className="shop-hero-title" style={{ fontSize: 22, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {session.user.displayName}
                  </h2>
                  <div style={{ fontSize: 12, color: 'var(--carbon-muted)', marginTop: 2 }}>
                    Prop. {settings?.proprietorName ?? 'J. Vigin'} · {settings?.location ?? 'Keezh Pammam, Marthandam'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ background: 'var(--carbon-inset)', borderColor: 'rgba(255,255,255,0.1)', color: '#fff', width: 38, height: 38 }}
                onClick={onSignOut}
                aria-label="Sign Out"
                title="Sign Out"
              >
                <LogOut size={16} />
              </button>
            </div>

            <div className="parts-hero-tabs">
              {isAdmin && (
                <button
                  type="button"
                  className={`parts-hero-tab ${profileSection === 'stats' ? 'active' : ''}`}
                  onClick={() => setProfileSection('stats')}
                >
                  Stats
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  className={`parts-hero-tab ${profileSection === 'team' ? 'active' : ''}`}
                  onClick={() => setProfileSection('team')}
                >
                  Team ({mechanics.length})
                </button>
              )}
              <button
                type="button"
                className={`parts-hero-tab ${profileSection === 'settings' ? 'active' : ''}`}
                onClick={() => setProfileSection('settings')}
              >
                {isAdmin ? 'Settings' : 'Account'}
              </button>
            </div>
          </section>

          {isAdmin && profileSection === 'stats' ? (
            <div className="settings-stack">
              {/* Group 1: Period & Total Collected */}
              <div className="settings-group-wrap">
                <div className="settings-group-label">Collections</div>
                <div className="segmented" style={{ width: '100%' }}>
                  {(['DAY', 'WEEK', 'MONTH'] as const).map((r) => (
                    <button key={r} type="button" className={`seg-btn ${summaryRange === r ? 'active' : ''}`} onClick={() => setSummaryRange(r)}>
                      {r === 'DAY' ? 'Day' : r === 'WEEK' ? 'Week' : 'Month'}
                    </button>
                  ))}
                </div>

                <div className="settings-group" style={{ marginTop: 4 }}>
                  <div className="settings-row" style={{ padding: '18px 16px', background: 'var(--orange-soft)' }}>
                    <div className="settings-text">
                      <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.07em', color: 'var(--orange-burnt)' }}>
                        TOTAL COLLECTED ({summaryRange})
                      </span>
                      <span className="mono" style={{ fontSize: 28, fontWeight: 800, color: 'var(--ink)', lineHeight: 1.15, marginTop: 2 }}>
                        {currency}{Number(summary?.collectedInRange ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </span>
                    </div>
                    <span className="badge badge-carbon">{summary?.deliveredInRange ?? 0} Delivered</span>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-left">
                      <div className="settings-icon"><Smartphone size={17} /></div>
                      <div className="settings-text">
                        <span className="settings-title">UPI</span>
                        <span className="settings-sub">QR &amp; online payments</span>
                      </div>
                    </div>
                    <span className="settings-val mono" style={{ color: 'var(--ink)', fontWeight: 800 }}>
                      {currency}{Number(summary?.upiCollected ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </span>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-left">
                      <div className="settings-icon"><Wallet size={17} /></div>
                      <div className="settings-text">
                        <span className="settings-title">Cash</span>
                        <span className="settings-sub">Counter cash received</span>
                      </div>
                    </div>
                    <span className="settings-val mono" style={{ color: 'var(--ink)', fontWeight: 800 }}>
                      {currency}{Number(summary?.cashCollected ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </span>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-left">
                      <div className="settings-icon"><CreditCard size={17} /></div>
                      <div className="settings-text">
                        <span className="settings-title">Card</span>
                        <span className="settings-sub">Debit &amp; credit card payments</span>
                      </div>
                    </div>
                    <span className="settings-val mono" style={{ color: 'var(--ink)', fontWeight: 800 }}>
                      {currency}{Number(summary?.cardCollected ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </span>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-left">
                      <div className="settings-icon danger"><Clock size={17} /></div>
                      <div className="settings-text">
                        <span className="settings-title danger">Pending / Unpaid</span>
                        <span className="settings-sub">Balance awaiting settlement</span>
                      </div>
                    </div>
                    <span className="settings-val mono" style={{ color: 'var(--danger)', fontWeight: 800 }}>
                      {currency}{Number(summary?.unpaidTotal ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Group 2: Workshop Pace */}
              <div className="settings-group-wrap">
                <div className="settings-group-label">Workshop Pace</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="settings-row-left">
                      <div className="settings-icon orange"><Timer size={17} /></div>
                      <div className="settings-text">
                        <span className="settings-title">Average Turnaround</span>
                        <span className="settings-sub">Check-in to delivery time</span>
                      </div>
                    </div>
                    <span className="settings-val mono" style={{ color: 'var(--ink)', fontWeight: 800 }}>
                      {summary?.avgTurnaroundHours ?? 0}h
                    </span>
                  </div>

                  <div style={{ padding: '16px 16px 14px' }}>
                    <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Deliveries — Last 7 Days</div>
                    <div className="bar-chart">
                      {(summary?.dailyBars ?? []).map((bar, idx) => {
                        const pct = Math.max(10, Math.round((bar.deliveredCount / maxBar) * 100));
                        const isToday = idx === (summary?.dailyBars.length ?? 0) - 1;
                        return (
                          <div key={bar.date} className="bar-col">
                            <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: isToday ? 'var(--orange-burnt)' : 'var(--ink-soft)' }}>
                              {bar.deliveredCount}
                            </span>
                            <div className={`bar-fill ${bar.deliveredCount > 0 ? 'active' : ''}`} style={{ height: `${pct}%` }} />
                            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)' }}>{bar.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : isAdmin && profileSection === 'team' ? (
            <div className="settings-stack">
              {/* Group 1: Active Roster */}
              <div className="settings-group-wrap">
                <div className="settings-group-label">Active Roster ({mechanics.length})</div>
                <div className="settings-group">
                  {mechanics.map((m) => {
                    const isOwner = m.accessRole === 'ADMIN';
                    return (
                      <div key={m.id} className="settings-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                        {editingMechId === m.id ? (
                          <>
                            <div className="form-grid" style={{ gap: 8 }}>
                              <input
                                className="pill-input"
                                style={{ height: 40, background: '#fff' }}
                                placeholder="Employee name"
                                value={editMechName}
                                onChange={(e) => setEditMechName(e.target.value)}
                              />
                              <input
                                className="pill-input"
                                style={{ height: 40, background: '#fff' }}
                                placeholder="Specialty (optional)"
                                value={editMechSpec}
                                onChange={(e) => setEditMechSpec(e.target.value)}
                              />
                              <input
                                className="pill-input"
                                type="email"
                                style={{ height: 40, background: '#fff' }}
                                placeholder="Login email (required for access)"
                                value={editMechEmail}
                                onChange={(e) => setEditMechEmail(e.target.value)}
                              />
                              <select
                                className="pill-select"
                                style={{ height: 40, background: '#fff' }}
                                value={editMechRole}
                                onChange={(e) => setEditMechRole(e.target.value as 'ADMIN' | 'MECHANIC')}
                              >
                                <option value="MECHANIC">Employee (Floor &amp; Intake)</option>
                                <option value="ADMIN">Owner / Admin (Full Access)</option>
                              </select>
                            </div>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <button type="button" className="btn-carbon" style={{ height: 36, padding: '0 16px', fontSize: 12 }} disabled={busy} onClick={() => handleSaveMechanic(m.id)}>
                                Save
                              </button>
                              <button type="button" className="btn-ghost" style={{ height: 36, padding: '0 14px', fontSize: 12 }} onClick={() => setEditingMechId(null)}>
                                Cancel
                              </button>
                            </div>
                          </>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                            <div className="settings-row-left">
                              <div className={`settings-icon ${isOwner ? 'orange' : ''}`} style={{ fontWeight: 800, fontSize: 13 }}>
                                {m.name.slice(0, 1).toUpperCase()}
                              </div>
                              <div className="settings-text">
                                <span className="settings-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  {m.name}
                                  <span className={`badge ${isOwner ? 'badge-teal' : 'badge-muted'}`} style={{ fontSize: 9.5, padding: '2px 7px' }}>
                                    {isOwner ? 'ADMIN' : 'EMPLOYEE'}
                                  </span>
                                </span>
                                <span className="settings-sub">
                                  {m.email ? m.email : 'No login email set — blocked from signing in'}
                                  {m.specialty ? ` · ${m.specialty}` : ''}
                                </span>
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ width: 32, height: 32 }}
                                aria-label={`Edit ${m.name}`}
                                onClick={() => {
                                  setEditingMechId(m.id);
                                  setEditMechName(m.name);
                                  setEditMechSpec(m.specialty ?? '');
                                  setEditMechEmail(m.email ?? '');
                                  setEditMechRole(m.accessRole ?? 'MECHANIC');
                                }}
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ width: 32, height: 32 }}
                                aria-label={`Remove ${m.name}`}
                                onClick={() => handleRemoveMechanic(m.id, m.name)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Group 2: Add Team Member */}
              <div className="settings-group-wrap">
                <div className="settings-group-label">Add Authorized Employee</div>
                <form className="settings-group" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }} onSubmit={handleAddMechanic}>
                  <div className="form-grid" style={{ gap: 10 }}>
                    <div className="field-group">
                      <label>Employee Name</label>
                      <input
                        className="pill-input"
                        style={{ height: 42 }}
                        placeholder="e.g., Suresh K."
                        value={newMechName}
                        onChange={(e) => setNewMechName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="field-group">
                      <label>Login Email</label>
                      <input
                        className="pill-input"
                        type="email"
                        style={{ height: 42 }}
                        placeholder="e.g., suresh@gmail.com"
                        value={newMechEmail}
                        onChange={(e) => setNewMechEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div className="field-group">
                      <label>Role</label>
                      <select
                        className="pill-select"
                        style={{ height: 42 }}
                        value={newMechRole}
                        onChange={(e) => setNewMechRole(e.target.value as 'ADMIN' | 'MECHANIC')}
                      >
                        <option value="MECHANIC">Employee (Floor &amp; Intake)</option>
                        <option value="ADMIN">Owner / Admin (Full Access)</option>
                      </select>
                    </div>
                    <div className="field-group">
                      <label>Specialty (optional)</label>
                      <input
                        className="pill-input"
                        style={{ height: 42 }}
                        placeholder="e.g., Engine & Brakes"
                        value={newMechSpec}
                        onChange={(e) => setNewMechSpec(e.target.value)}
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn-carbon" style={{ width: '100%', height: 42 }} disabled={busy}>
                    <Plus size={15} /> Add Employee
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <div className="settings-stack">
              {/* Group 1: Workshop */}
              <div className="settings-group-wrap">
                <div className="settings-group-label">Workshop</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="settings-row-left">
                      <div className="settings-icon orange">
                        <Store size={17} />
                      </div>
                      <div className="settings-text">
                        <span className="settings-title">{settings?.shopName ?? 'Moto Planet'}</span>
                        <span className="settings-sub">
                          Prop. {settings?.proprietorName ?? 'J. Vigin'} · {settings?.location ?? 'Keezh Pammam, Marthandam'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isAdmin && settings && (
                    <>
                      <div className="settings-row">
                        <div className="settings-row-left">
                          <div className="settings-icon">
                            <MessageCircle size={17} />
                          </div>
                          <div className="settings-text">
                            <span className="settings-title">Tamil + English WhatsApp</span>
                            <span className="settings-sub">Send bilingual tracking &amp; bill updates</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.tamilWhatsapp}
                          aria-label="Toggle Tamil and English WhatsApp messages"
                          className={`ios-switch ${settings.tamilWhatsapp ? 'on' : ''}`}
                          onClick={() => toggleSetting('tamilWhatsapp')}
                        >
                          <span className="ios-switch-thumb" />
                        </button>
                      </div>

                      <div className="settings-row">
                        <div className="settings-row-left">
                          <div className="settings-icon">
                            <Receipt size={17} />
                          </div>
                          <div className="settings-text">
                            <span className="settings-title">GST on Bills</span>
                            <span className="settings-sub">Apply {Number(settings.gstPercent)}% tax on final invoices</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.gstEnabled}
                          aria-label="Toggle GST on bills"
                          className={`ios-switch ${settings.gstEnabled ? 'on' : ''}`}
                          onClick={() => toggleSetting('gstEnabled')}
                        >
                          <span className="ios-switch-thumb" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Group 2: Account */}
              <div className="settings-group-wrap">
                <div className="settings-group-label">Account</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="settings-row-left">
                      <div className="settings-icon">
                        <Mail size={17} />
                      </div>
                      <div className="settings-text">
                        <span className="settings-title">Email</span>
                        <span className="settings-sub">{session.user.email}</span>
                      </div>
                    </div>
                    <span className="badge badge-muted">{session.user.role}</span>
                  </div>

                  <a className="settings-row" href={apiUrl('/privacy')} target="_blank" rel="noreferrer">
                    <div className="settings-row-left">
                      <div className="settings-icon">
                        <Shield size={17} />
                      </div>
                      <div className="settings-text">
                        <span className="settings-title">Privacy Policy</span>
                        <span className="settings-sub">Data handling &amp; customer tracking policy</span>
                      </div>
                    </div>
                    <ChevronRight size={17} color="var(--ink-soft)" />
                  </a>
                </div>
              </div>

              {/* Group 3: Session & Danger */}
              <div className="settings-group-wrap">
                <div className="settings-group-label">Session</div>
                <div className="settings-group">
                  <button type="button" className="settings-row" onClick={onSignOut}>
                    <div className="settings-row-left">
                      <div className="settings-icon">
                        <LogOut size={17} />
                      </div>
                      <div className="settings-text">
                        <span className="settings-title">Sign Out</span>
                        <span className="settings-sub">Log out from this device</span>
                      </div>
                    </div>
                    <ChevronRight size={17} color="var(--ink-soft)" />
                  </button>

                  {!confirmDelete ? (
                    <button type="button" className="settings-row" onClick={() => setConfirmDelete(true)}>
                      <div className="settings-row-left">
                        <div className="settings-icon danger">
                          <Trash2 size={17} />
                        </div>
                        <div className="settings-text">
                          <span className="settings-title danger">Delete Account</span>
                          <span className="settings-sub">Permanently remove this account</span>
                        </div>
                      </div>
                      <ChevronRight size={17} color="var(--danger)" />
                    </button>
                  ) : (
                    <div className="settings-row" style={{ flexWrap: 'wrap', background: 'var(--danger-bg)' }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--danger)' }}>
                        Permanently delete your account?
                      </span>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" className="btn-danger" style={{ background: 'var(--danger)', color: '#fff', border: 'none' }} disabled={busy} onClick={handleDeleteAccount}>
                          Confirm Delete
                        </button>
                        <button type="button" className="btn-ghost" style={{ height: 38 }} onClick={() => setConfirmDelete(false)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Bike Arrived Check-In Modal */}
      {arrivingRequest && (
        <BikeArrivedModal
          token={session.accessToken}
          request={arrivingRequest}
          mechanics={mechanics}
          parts={parts}
          packages={packages}
          currency={currency}
          onClose={() => setArrivingRequest(null)}
          onCheckedIn={(updatedReq, createdJob) => {
            setArrivingRequest(null);
            setRequests((prev) => prev.filter((r) => r.id !== updatedReq.id));
            setJobs((prev) => (prev.some((j) => j.id === createdJob.id) ? prev : [createdJob, ...prev]));
            setFloorFilter('ALL');
            setNotice(`${createdJob.vehicleLabel ?? 'Bike'} (${createdJob.plateNumber ?? createdJob.jobCode}) moved to Floor!`);
            if (isAdmin) getShopSummary(session.accessToken, summaryRange).then(setSummary).catch(() => {});
          }}
        />
      )}

      {/* Job Detail Sheet (DocSpot Right Phone) */}
      {selectedJob && (
        <DeliveryBillModal
          token={session.accessToken}
          job={selectedJob}
          parts={parts}
          packages={packages}
          currency={currency}
          settings={settings}
          isAdmin={isAdmin}
          onClose={() => setSelectedJob(null)}
          onUpdated={(updated) => {
            setSelectedJob(updated);
            setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
            if (isAdmin) getShopSummary(session.accessToken, summaryRange).then(setSummary).catch(() => {});
          }}
          onCatalogRefresh={() => {
            listParts(session.accessToken).then(setParts).catch(() => {});
            if (isAdmin) listPriceAudit(session.accessToken).then(setAuditLogs).catch(() => {});
          }}
        />
      )}

      {/* Dark Floating Dock: 4 clean tabs (Home · Floor · Parts · Profile) */}
      {tab !== 'intake' && (
        <nav className="floating-dock" aria-label="Mobile navigation">
          {([
            { key: 'home', label: 'Home', icon: Home },
            { key: 'floor', label: 'Floor', icon: Layers },
            { key: 'catalog', label: 'Parts', icon: Package },
            { key: 'profile', label: 'Profile', icon: User },
          ] as const).map(({ key, label, icon: Icon }) => {
            const isActive = tab === key;
            return (
              <button key={key} type="button" className={`dock-btn ${isActive ? 'active' : ''}`} onClick={() => setTab(key)}>
                <Icon size={18} />
                {isActive && <span>{label}</span>}
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}

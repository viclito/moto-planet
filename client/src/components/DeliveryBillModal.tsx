import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Cog,
  Download,
  Droplets,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Package,
  Pencil,
  Phone,
  Plus,
  Search,
  Share2,
  Trash2,
  User,
  Wrench,
  X,
} from 'lucide-react';
import {
  addJobLineItem,
  applyServicePackage,
  getWhatsappLink,
  removeJobLineItem,
  updateJobDiscount,
  updateJobPayment,
  updateJobStatus,
  type JobStatus,
  type PackageDto,
  type PartDto,
  type PaymentMethod,
  type PaymentStatus,
  type ServiceJobDto,
  type ShopSettingsDto,
} from '../net/motoNet';
import {
  buildShopInfo,
  dataUrlToFile,
  saveOrDownloadBlob,
  generateInvoiceImageBlob,
  generateInvoicePdfBlob,
  shareOrDownloadFiles,
  type InvoicePhoto,
} from '../utils/invoiceGenerator';

interface DeliveryBillModalProps {
  token: string;
  job: ServiceJobDto;
  parts: PartDto[];
  packages: PackageDto[];
  currency: string;
  settings?: ShopSettingsDto | null;
  isAdmin: boolean;
  onClose: () => void;
  onUpdated: (job: ServiceJobDto) => void;
  onCatalogRefresh: () => void;
}

const BRANDS = ['ALL', 'KTM', 'Bajaj', 'Honda', 'TVS', 'Hero', 'Yamaha'];
const QUICK_LABOR_LABELS = ['Service Labor', 'Washing & Polish', 'Chain Lube', 'Tuning'];

const STATUS_META: {
  value: JobStatus;
  label: string;
  dot: string;
  pillCls: 'bay' | 'parts' | 'ready' | 'done';
}[] = [
  { value: 'RECEIVED', label: 'Received', dot: '#ff7a1a', pillCls: 'bay' },
  { value: 'DIAGNOSING', label: 'Diagnosing', dot: '#ff7a1a', pillCls: 'bay' },
  { value: 'WAITING_PARTS', label: 'Waiting Parts', dot: '#2563eb', pillCls: 'parts' },
  { value: 'IN_PROGRESS', label: 'In Progress', dot: '#ff7a1a', pillCls: 'bay' },
  { value: 'READY', label: 'Ready', dot: '#16a34a', pillCls: 'ready' },
  { value: 'DELIVERED', label: 'Delivered', dot: '#969690', pillCls: 'done' },
  { value: 'CANCELLED', label: 'Cancelled', dot: '#dc2626', pillCls: 'done' },
];

function statusMetaFor(status: JobStatus) {
  return STATUS_META.find((s) => s.value === status) ?? STATUS_META[0];
}

function elapsedShort(iso: string | null): string {
  if (!iso) return '0m';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m`;
  return `${Math.floor(hrs / 24)}d ${hrs % 24}h`;
}

function formatMoney(currency: string, val: number): string {
  return `${currency}${Math.round(val).toLocaleString('en-IN')}`;
}

function getJobOverdueMinutes(job: ServiceJobDto): number {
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
  return diffMs > 0 ? Math.max(1, Math.floor(diffMs / 60000)) : 0;
}

function formatOverdue(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h${mins % 60 > 0 ? ` ${mins % 60}m` : ''}`;
  return `${Math.floor(hrs / 24)}d ${hrs % 24}h`;
}

function toDatetimeLocalValue(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 2 * 3600000);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DeliveryBillModal({
  token,
  job,
  parts,
  packages,
  currency,
  settings = null,
  isAdmin,
  onClose,
  onUpdated,
  onCatalogRefresh,
}: DeliveryBillModalProps) {
  const [innerTab, setInnerTab] = useState<'bill' | 'parts' | 'status' | 'invoice'>('bill');
  const [invoicePhotos, setInvoicePhotos] = useState<InvoicePhoto[]>([]);
  const [invoiceBusy, setInvoiceBusy] = useState<string | null>(null);
  const [invoiceNotice, setInvoiceNotice] = useState<string | null>(null);
  const [showSendChooser, setShowSendChooser] = useState(false);
  const [markDeliveredOnSend, setMarkDeliveredOnSend] = useState(job.status !== 'DELIVERED');
  const photoInputRef = useRef<HTMLInputElement>(null);
  const shopInfo = useMemo(() => buildShopInfo(settings, currency), [settings, currency]);
  const [brandFilter, setBrandFilter] = useState<string>(job.vehicleBrand || 'ALL');
  const [catFilter, setCatFilter] = useState<'ALL' | 'PART' | 'OIL' | 'CONSUMABLE'>('ALL');
  const [query, setQuery] = useState('');
  const [editingPartId, setEditingPartId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [updateMaster, setUpdateMaster] = useState(false);

  const [laborLabel, setLaborLabel] = useState('Service Labor');
  const [laborPrice, setLaborPrice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(job.paymentMethod ?? 'UPI');
  const [discountMode, setDiscountMode] = useState<'FLAT' | 'PCT'>('FLAT');
  const [discountInput, setDiscountInput] = useState(() =>
    Number(job.discountAmount ?? 0) > 0 ? String(Math.round(Number(job.discountAmount))) : ''
  );
  const [customEtaInput, setCustomEtaInput] = useState(() => toDatetimeLocalValue(job.promisedAt));
  const [notifyEtaWhatsapp, setNotifyEtaWhatsapp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dynamicBrands = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = ['ALL'];
    for (const raw of [...BRANDS.slice(1), job.vehicleBrand ?? '', ...parts.map((p) => p.brand)]) {
      const clean = raw.trim();
      if (!clean || clean.toUpperCase() === 'ALL' || clean.toUpperCase() === 'UNIVERSAL') continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
    return out;
  }, [job.vehicleBrand, parts]);

  const visibleParts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return parts.filter((p) => {
      const matchBrand =
        brandFilter === 'ALL' ||
        p.brand.toLowerCase() === brandFilter.toLowerCase() ||
        p.brand.toUpperCase() === 'UNIVERSAL';
      const matchCat = catFilter === 'ALL' || p.category.toUpperCase() === catFilter;
      const matchQ = !q || p.name.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q);
      return matchBrand && matchCat && matchQ;
    });
  }, [parts, brandFilter, catFilter, query]);

  const filteredPackages = useMemo(() => {
    const vehicleBrand = (job.vehicleBrand ?? '').trim().toLowerCase();
    if (!vehicleBrand) return packages;
    return packages.filter((pkg) => {
      const pkgBrand = pkg.brand.trim().toLowerCase();
      return pkgBrand === vehicleBrand || pkgBrand === 'universal' || pkgBrand === 'all';
    });
  }, [packages, job.vehicleBrand]);

  const billQtyByPartId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of job.items) {
      if (item.partItemId) {
        map.set(item.partItemId, (map.get(item.partItemId) ?? 0) + item.quantity);
      }
    }
    return map;
  }, [job.items]);

  const partsSum = useMemo(
    () => job.items.filter((i) => i.itemType === 'PART').reduce((acc, i) => acc + Number(i.lineTotal), 0),
    [job.items]
  );

  const laborSum = useMemo(
    () => job.items.filter((i) => i.itemType === 'LABOR').reduce((acc, i) => acc + Number(i.lineTotal), 0),
    [job.items]
  );

  const currentMeta = statusMetaFor(job.status);
  const payClass = job.paymentStatus === 'PAID' ? 'paid' : job.paymentStatus === 'PARTIAL' ? 'partial' : 'unpaid';
  const hasEstimate = job.estimatedCost != null && Number(job.estimatedCost) > 0;
  const discountAmount = Number(job.discountAmount ?? 0);
  const totalBill = Number(job.totalAmount ?? 0);
  const gstAmount = Number(job.gstAmount ?? 0);
  const overdueMinutes = getJobOverdueMinutes(job);
  const isJobOverdue = overdueMinutes > 0;

  async function handleAddPart(part: PartDto, overridePrice?: number, persistMaster = false) {
    const price = overridePrice ?? Number(part.defaultPrice);
    if (!Number.isFinite(price) || price < 0) {
      setError('Enter a valid price.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await addJobLineItem(token, job.id, {
        partItemId: part.id,
        itemType: 'PART',
        label: part.name,
        unitPrice: price,
        quantity: 1,
        updateCatalogRate: persistMaster,
      });
      onUpdated(updated);
      if (persistMaster) onCatalogRefresh();
      setEditingPartId(null);
      setUpdateMaster(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add part.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyPackage(pkg: PackageDto) {
    setBusy(true);
    setError(null);
    try {
      onUpdated(await applyServicePackage(token, job.id, pkg.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply package.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddLabor() {
    const amt = Number(laborPrice);
    if (!laborLabel.trim() || !Number.isFinite(amt) || amt <= 0) {
      setError('Enter a labor label and valid amount.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await addJobLineItem(token, job.id, {
        partItemId: null,
        itemType: 'LABOR',
        label: laborLabel.trim(),
        unitPrice: amt,
        quantity: 1,
        updateCatalogRate: false,
      });
      onUpdated(updated);
      setLaborPrice('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add labor.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveItem(itemId: string) {
    setBusy(true);
    setError(null);
    try {
      onUpdated(await removeJobLineItem(token, job.id, itemId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove item.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStatus(status: JobStatus) {
    setBusy(true);
    setError(null);
    try {
      onUpdated(await updateJobStatus(token, job.id, status));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleExtendEta(nextIso: string) {
    const parsed = new Date(nextIso);
    if (Number.isNaN(parsed.getTime())) {
      setError('Pick a valid delivery date and time.');
      return;
    }
    setBusy(true);
    setError(null);
    setInvoiceNotice(null);
    try {
      const label = parsed.toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      });
      const updated = await updateJobStatus(
        token,
        job.id,
        job.status,
        `Delivery ETA extended to ${label}`,
        parsed.toISOString()
      );
      onUpdated(updated);
      setCustomEtaInput(toDatetimeLocalValue(updated.promisedAt));
      setInvoiceNotice(`Delivery ETA updated to ${label}.`);
      if (notifyEtaWhatsapp) {
        const wa = await getWhatsappLink(token, updated.id).catch(() => null);
        if (wa?.url) window.open(wa.url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not extend delivery ETA.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyDiscount(overrideAmount?: number) {
    const subtotal = partsSum + laborSum;
    let amount = 0;
    if (overrideAmount !== undefined) {
      amount = Math.max(0, overrideAmount);
    } else {
      const raw = Number(discountInput);
      if (!Number.isFinite(raw) || raw < 0) {
        setError('Enter a valid discount amount.');
        return;
      }
      amount = discountMode === 'PCT' ? Math.round((subtotal * Math.min(raw, 100)) / 100) : raw;
    }
    setBusy(true);
    setError(null);
    setInvoiceNotice(null);
    try {
      const updated = await updateJobDiscount(token, job.id, amount);
      onUpdated(updated);
      setDiscountInput(Number(updated.discountAmount ?? 0) > 0 ? String(Math.round(Number(updated.discountAmount))) : '');
      setDiscountMode('FLAT');
      setInvoiceNotice(
        Number(updated.discountAmount ?? 0) > 0
          ? `Applied discount of ${formatMoney(currency, Number(updated.discountAmount))}.`
          : 'Discount removed.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update discount.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePayment(status: PaymentStatus) {
    setBusy(true);
    setError(null);
    try {
      onUpdated(await updateJobPayment(token, job.id, { paymentStatus: status, paymentMethod }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWhatsAppOnly() {
    setBusy(true);
    setError(null);
    try {
      const wa = await getWhatsappLink(token, job.id);
      window.open(wa.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open WhatsApp.');
    } finally {
      setBusy(false);
    }
  }

  function openSendBillChooser() {
    setMarkDeliveredOnSend(job.status !== 'DELIVERED');
    setShowSendChooser(true);
  }

  async function ensureDeliveredIfNeeded(): Promise<ServiceJobDto> {
    if (markDeliveredOnSend && job.status !== 'DELIVERED') {
      const updated = await updateJobStatus(token, job.id, 'DELIVERED', 'Bike delivered with final bill');
      onUpdated(updated);
      return updated;
    }
    return job;
  }

  async function handleSendBillOption(mode: 'pdf' | 'png' | 'whatsapp') {
    setBusy(true);
    setInvoiceBusy(mode === 'pdf' ? 'share-pdf' : mode === 'png' ? 'share-png' : 'wa');
    setError(null);
    setInvoiceNotice(null);
    try {
      const targetJob = await ensureDeliveredIfNeeded();
      if (mode === 'whatsapp') {
        const wa = await getWhatsappLink(token, targetJob.id);
        window.open(wa.url, '_blank', 'noopener,noreferrer');
        setShowSendChooser(false);
        return;
      }

      const primary =
        mode === 'pdf'
          ? await generateInvoicePdfBlob(targetJob, settings, currency, invoicePhotos)
          : await generateInvoiceImageBlob(targetJob, settings, currency);
      const mime = mode === 'pdf' ? 'application/pdf' : 'image/png';
      const files: File[] = [new File([primary.blob], primary.filename, { type: mime })];
      if (mode === 'png' && invoicePhotos.length > 0) {
        for (const p of invoicePhotos) {
          const f = dataUrlToFile(p.dataUrl, p.name);
          if (f) files.push(f);
        }
      }
      const outcome = await shareOrDownloadFiles(
        files,
        `Moto Planet Invoice #${targetJob.jobCode}`,
        buildShareMessage()
      );
      if (outcome === 'shared') {
        setInvoiceNotice(mode === 'pdf' ? 'Invoice PDF shared.' : 'Bill photo shared.');
        setShowSendChooser(false);
      } else if (outcome === 'downloaded') {
        setInvoiceNotice(
          `${mode === 'pdf' ? 'PDF' : 'Bill photo'} downloaded — attach it in the WhatsApp chat that just opened.`
        );
        setShowSendChooser(false);
        setInnerTab('invoice');
        const wa = await getWhatsappLink(token, targetJob.id).catch(() => null);
        if (wa?.url) window.open(wa.url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send invoice.');
    } finally {
      setBusy(false);
      setInvoiceBusy(null);
    }
  }

  function handleAddPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    const remaining = Math.max(0, 6 - invoicePhotos.length);
    const chosen = files.slice(0, remaining);
    for (const file of chosen) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        setInvoicePhotos((prev) =>
          prev.length >= 6
            ? prev
            : [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: file.name, dataUrl: reader.result as string }]
        );
      };
      reader.readAsDataURL(file);
    }
    event.target.value = '';
  }

  function buildShareMessage(): string {
    const lines = [
      `${shopInfo.shopName}`,
      `Invoice #${job.jobCode} · ${job.vehicleLabel ?? 'Bike'} (${job.plateNumber ?? job.jobCode})`,
      `Total: ${formatMoney(currency, totalBill)} · ${job.paymentStatus}`,
    ];
    if (job.trackingUrl) lines.push(`Track / Details: ${job.trackingUrl}`);
    return lines.join('\n');
  }

  async function handleDownloadPdf() {
    setInvoiceBusy('pdf');
    setInvoiceNotice(null);
    setError(null);
    try {
      const { blob, filename } = await generateInvoicePdfBlob(job, settings, currency, invoicePhotos);
      const outcome = await saveOrDownloadBlob(blob, filename);
      if (outcome !== 'cancelled') {
        setInvoiceNotice(outcome === 'shared' ? `Opened share sheet for ${filename}.` : `Saved PDF invoice (${filename}).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate PDF invoice.');
    } finally {
      setInvoiceBusy(null);
    }
  }

  async function handleDownloadPhoto() {
    setInvoiceBusy('png');
    setInvoiceNotice(null);
    setError(null);
    try {
      const { blob, filename } = await generateInvoiceImageBlob(job, settings, currency);
      const outcome = await saveOrDownloadBlob(blob, filename);
      if (outcome !== 'cancelled') {
        setInvoiceNotice(outcome === 'shared' ? `Opened share sheet for ${filename}.` : `Saved bill photo (${filename}).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate bill photo.');
    } finally {
      setInvoiceBusy(null);
    }
  }

  async function handleShareInvoice(kind: 'pdf' | 'png') {
    setInvoiceBusy(kind === 'pdf' ? 'share-pdf' : 'share-png');
    setInvoiceNotice(null);
    setError(null);
    try {
      const primary =
        kind === 'pdf'
          ? await generateInvoicePdfBlob(job, settings, currency, invoicePhotos)
          : await generateInvoiceImageBlob(job, settings, currency);
      const mime = kind === 'pdf' ? 'application/pdf' : 'image/png';
      const files: File[] = [new File([primary.blob], primary.filename, { type: mime })];
      // When sharing bill photo, also attach any proof photos the mechanic added
      if (kind === 'png' && invoicePhotos.length > 0) {
        for (const p of invoicePhotos) {
          const f = dataUrlToFile(p.dataUrl, p.name);
          if (f) files.push(f);
        }
      }
      const outcome = await shareOrDownloadFiles(
        files,
        `Moto Planet Invoice #${job.jobCode}`,
        buildShareMessage()
      );
      if (outcome === 'shared') {
        setInvoiceNotice(kind === 'pdf' ? 'Invoice PDF shared.' : 'Bill photo shared.');
      } else if (outcome === 'downloaded') {
        setInvoiceNotice(
          `${kind === 'pdf' ? 'PDF' : 'Bill photo'} downloaded — attach it in the WhatsApp chat that just opened.`
        );
        const wa = await getWhatsappLink(token, job.id).catch(() => null);
        if (wa?.url) window.open(wa.url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not share invoice.');
    } finally {
      setInvoiceBusy(null);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="detail-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={job.vehicleLabel ?? 'Open Job'}>
        {/* Pinned Standard Header */}
        <header className="job-sheet-header">
          <div className="job-sheet-topbar">
            <div className="job-sheet-topbar-left">
              <span className="badge badge-muted mono">{job.jobCode}</span>
              <span className={`status-dot-pill ${currentMeta.pillCls}`}>
                <span className="s-dot" />
                {currentMeta.label}
              </span>
              {job.priority === 'URGENT' && (
                <span className="badge badge-danger">
                  <AlertTriangle size={11} /> Urgent
                </span>
              )}
              <span className={`job-pay-badge ${payClass}`}>{job.paymentStatus}</span>
            </div>
            <button type="button" className="circle-btn" style={{ width: 34, height: 34 }} onClick={onClose} aria-label="Close job">
              <X size={17} />
            </button>
          </div>

          <div className="job-sheet-identity">
            <div className="job-sheet-brand-mark" aria-hidden="true">
              {(job.vehicleBrand ?? 'MP').slice(0, 3).toUpperCase()}
            </div>
            <div className="job-sheet-id-text">
              <h2 className="job-sheet-title">{job.vehicleLabel ?? 'Motorcycle'}</h2>
              <div className="job-sheet-sub">
                <span className="mono" style={{ color: 'var(--ink)', fontWeight: 700 }}>
                  {job.plateNumber ?? job.jobCode}
                </span>
                <span>·</span>
                <span>{job.customerName}</span>
                {hasEstimate && (
                  <>
                    <span>·</span>
                    <span className="mono" style={{ color: 'var(--orange-burnt)', fontWeight: 700 }}>
                      Est. {formatMoney(currency, Number(job.estimatedCost))}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 3-Tile Summary Strip */}
          <div className="detail-stats-3">
            <div className="stat-pill-box">
              <div className="stat-pill-val">{elapsedShort(job.receivedAt)}</div>
              <div className="stat-pill-lbl">In Shop</div>
            </div>
            <div className="stat-pill-box">
              <div className="stat-pill-val">{formatMoney(currency, partsSum + laborSum)}</div>
              <div className="stat-pill-lbl">{job.items.length} {job.items.length === 1 ? 'Item' : 'Items'}</div>
            </div>
            <div className="stat-pill-box elevated">
              <div className="stat-pill-val">{formatMoney(currency, totalBill)}</div>
              <div className="stat-pill-lbl">{gstAmount > 0 ? 'Incl. GST' : 'Total Bill'}</div>
            </div>
          </div>

          {/* Standard Segmented Tab Bar */}
          <div className="job-seg-tabs" role="tablist" aria-label="Job sections">
            <button
              type="button"
              role="tab"
              aria-selected={innerTab === 'bill'}
              className={`job-seg-btn ${innerTab === 'bill' ? 'active' : ''}`}
              onClick={() => setInnerTab('bill')}
            >
              Bill ({job.items.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={innerTab === 'parts'}
              className={`job-seg-btn ${innerTab === 'parts' ? 'active' : ''}`}
              onClick={() => setInnerTab('parts')}
            >
              Add Parts
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={innerTab === 'status'}
              className={`job-seg-btn ${innerTab === 'status' ? 'active' : ''}`}
              onClick={() => setInnerTab('status')}
            >
              Status
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={innerTab === 'invoice'}
              className={`job-seg-btn ${innerTab === 'invoice' ? 'active' : ''}`}
              onClick={() => setInnerTab('invoice')}
            >
              Invoice
            </button>
          </div>
        </header>

        {/* Hidden photo input accessible from both Invoice tab and Send Bill chooser */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={handleAddPhotos}
        />

        {/* Scrollable Body */}
        <div className="detail-scroll">
          {isJobOverdue && (
            <div className="job-overdue-strip" role="alert">
              <span className="job-overdue-strip-lead">
                <AlertTriangle size={15} />
                <span>Past promised ETA by {formatOverdue(overdueMinutes)}</span>
              </span>
              <button
                type="button"
                className="overdue-action-btn solid"
                style={{ height: 28, fontSize: 11 }}
                onClick={() => setInnerTab('status')}
              >
                Extend Time
              </button>
            </div>
          )}

          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
                <X size={15} />
              </button>
            </div>
          )}

          {innerTab === 'bill' ? (
            <>
              {!isAdmin && (
                <div
                  style={{
                    padding: '9px 12px',
                    borderRadius: 12,
                    background: 'var(--tile)',
                    border: '1px solid var(--border)',
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--ink-muted)',
                  }}
                >
                  View-only mode · You can update Repair Stage &amp; Delivery ETA in Status. Only the owner can edit bills, discounts, or payments.
                </div>
              )}

              {/* 1. Part Selection & Brand-Filtered Service Packages (Owner only) */}
              {isAdmin && (
                <section className="job-section-card">
                  <div className="job-section-head">
                    <span className="job-section-title">1. Parts &amp; Packages</span>
                    <span className="badge badge-muted">{job.vehicleBrand || 'Universal'}</span>
                  </div>

                  <button
                    type="button"
                    className="intake-open-picker-btn"
                    onClick={() => setInnerTab('parts')}
                  >
                    <Plus size={15} /> Add Parts from Catalog
                  </button>

                  {filteredPackages.length > 0 && (
                    <div className="intake-parts-group">
                      {filteredPackages.map((pkg) => (
                        <div key={pkg.id} className="intake-parts-group-row">
                          <div className="intake-part-lead">
                            <div className="intake-part-icon" aria-hidden="true">
                              <Package size={16} />
                            </div>
                            <div className="intake-part-meta">
                              <strong>{pkg.name}</strong>
                              <small>
                                {pkg.brand} · {pkg.items.length} items included
                              </small>
                            </div>
                          </div>
                          <div className="intake-part-actions">
                            <span className="intake-part-line-total mono">
                              {formatMoney(currency, Number(pkg.totalPrice))}
                            </span>
                            <button
                              type="button"
                              className="btn-carbon"
                              style={{ height: 32, padding: '0 12px', fontSize: 11.5, borderRadius: 999 }}
                              disabled={busy}
                              onClick={() => handleApplyPackage(pkg)}
                            >
                              Apply
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* 2. Add Labor Charge (Owner only) */}
              {isAdmin && (
                <section className="job-section-card">
                <div className="job-section-head">
                  <span className="job-section-title">2. Add Labor Charge</span>
                </div>
                <div className="chip-row">
                  {QUICK_LABOR_LABELS.map((lbl) => (
                    <button
                      key={lbl}
                      type="button"
                      className={`chip ${laborLabel === lbl ? 'active' : ''}`}
                      style={{ height: 30, padding: '0 11px', fontSize: 11.5 }}
                      onClick={() => setLaborLabel(lbl)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="job-labor-form">
                  <input
                    className="pill-input"
                    style={{ height: 42, fontSize: 13 }}
                    placeholder="Labor label"
                    value={laborLabel}
                    onChange={(e) => setLaborLabel(e.target.value)}
                  />
                  <input
                    className="pill-input mono"
                    type="number"
                    min="0"
                    inputMode="numeric"
                    style={{ height: 42, fontSize: 13 }}
                    placeholder={currency}
                    value={laborPrice}
                    onChange={(e) => setLaborPrice(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddLabor();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-carbon"
                    style={{ height: 42, padding: '0 14px', fontSize: 12.5, borderRadius: 12 }}
                    disabled={busy}
                    onClick={handleAddLabor}
                  >
                    <Plus size={14} /> Add
                  </button>
                </div>
                </section>
              )}

              {/* 3. Items on Bill */}
              <section className="job-section-card">
                <div className="job-section-head">
                  <span className="job-section-title">3. Items on Bill</span>
                  <span className="badge badge-muted mono">
                    {job.items.length} {job.items.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <div className="intake-parts-group">
                  {job.items.length === 0 ? (
                    <button
                      type="button"
                      className="intake-parts-group-row"
                      style={{ width: '100%', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                      onClick={() => setInnerTab('parts')}
                    >
                      <div className="intake-part-lead">
                        <div className="intake-part-icon" aria-hidden="true">
                          <Wrench size={16} />
                        </div>
                        <div className="intake-part-meta">
                          <strong>No items added yet</strong>
                          <small>Tap to select parts or add labor above</small>
                        </div>
                      </div>
                      <ChevronRight size={16} color="var(--ink-muted)" />
                    </button>
                  ) : (
                    job.items.map((item) => (
                      <div key={item.id} className="intake-parts-group-row">
                        <div className="intake-part-lead">
                          <div
                            className={`intake-part-icon ${item.itemType === 'PART' ? 'is-active' : ''}`}
                            aria-hidden="true"
                          >
                            {item.itemType === 'LABOR' ? <Wrench size={15} /> : <Cog size={15} />}
                          </div>
                          <div className="intake-part-meta">
                            <strong>{item.label}</strong>
                            <small className="mono">
                              {item.itemType === 'LABOR' ? 'Labor' : 'Part'} ·{' '}
                              {formatMoney(currency, Number(item.unitPrice))} × {item.quantity}
                            </small>
                          </div>
                        </div>
                        <div className="intake-part-actions">
                          <span className="intake-part-line-total mono">
                            {formatMoney(currency, Number(item.lineTotal))}
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 30, height: 30, borderRadius: 9 }}
                              disabled={busy}
                              onClick={() => handleRemoveItem(item.id)}
                              aria-label={`Remove ${item.label}`}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* 4. Optional Discount (before Final Total, Owner only) */}
              {isAdmin && job.items.length > 0 && (
                <section className="job-section-card">
                  <div className="job-section-head">
                    <span className="job-section-title">4. Discount</span>
                    {discountAmount > 0 ? (
                      <span className="badge" style={{ background: '#e8f8ee', color: '#166534' }}>
                        -{formatMoney(currency, discountAmount)} applied
                      </span>
                    ) : (
                      <span className="badge badge-muted">Optional</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <div style={{ display: 'inline-flex', background: 'var(--tile)', borderRadius: 10, padding: 2, border: '1px solid var(--border)', flexShrink: 0 }}>
                      <button
                        type="button"
                        className={`chip ${discountMode === 'FLAT' ? 'active' : ''}`}
                        style={{ height: 34, padding: '0 11px', fontSize: 12, border: 'none' }}
                        onClick={() => setDiscountMode('FLAT')}
                      >
                        {currency}
                      </button>
                      <button
                        type="button"
                        className={`chip ${discountMode === 'PCT' ? 'active' : ''}`}
                        style={{ height: 34, padding: '0 11px', fontSize: 12, border: 'none' }}
                        onClick={() => setDiscountMode('PCT')}
                      >
                        %
                      </button>
                    </div>
                    <input
                      className="pill-input mono"
                      type="number"
                      min="0"
                      max={discountMode === 'PCT' ? '100' : undefined}
                      inputMode="numeric"
                      style={{ height: 40, flex: 1, fontSize: 13 }}
                      placeholder={discountMode === 'PCT' ? 'e.g. 10' : 'e.g. 200'}
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleApplyDiscount();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn-carbon"
                      style={{ height: 40, padding: '0 14px', fontSize: 12, borderRadius: 12 }}
                      disabled={busy}
                      onClick={() => void handleApplyDiscount()}
                    >
                      Apply
                    </button>
                  </div>
                  {discountAmount > 0 && (
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ height: 30, fontSize: 11.5, alignSelf: 'flex-start', padding: '0 11px' }}
                      disabled={busy}
                      onClick={() => void handleApplyDiscount(0)}
                    >
                      Remove Discount
                    </button>
                  )}
                </section>
              )}

              {/* 5. Final Bill Summary & Payment Status */}
              <section className="job-section-card">
                <div className="job-section-head">
                  <span className="job-section-title">5. Total Bill &amp; Payment</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`job-pay-badge ${payClass}`}>{job.paymentStatus}</span>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                      onClick={() => setInnerTab('invoice')}
                    >
                      <FileText size={12} /> Invoice
                    </button>
                  </div>
                </div>

                <div className="intake-parts-group">
                  <div className="job-bill-breakdown">
                    <div className="job-bill-line">
                      <span>Parts Subtotal</span>
                      <span className="mono">{formatMoney(currency, partsSum)}</span>
                    </div>
                    <div className="job-bill-line">
                      <span>Labor Subtotal</span>
                      <span className="mono">{formatMoney(currency, laborSum)}</span>
                    </div>
                    {discountAmount > 0 && (
                      <div className="job-bill-line" style={{ color: '#166534' }}>
                        <span>Discount</span>
                        <span className="mono">-{formatMoney(currency, discountAmount)}</span>
                      </div>
                    )}
                    {gstAmount > 0 && (
                      <div className="job-bill-line">
                        <span>GST{shopInfo.gstPercent > 0 ? ` (${shopInfo.gstPercent}%)` : ''}</span>
                        <span className="mono">{formatMoney(currency, gstAmount)}</span>
                      </div>
                    )}
                    <div className="job-bill-line is-total">
                      <span>{job.paymentStatus === 'PAID' ? 'Total Paid' : 'Total Due'}</span>
                      <span className="mono">{formatMoney(currency, totalBill)}</span>
                    </div>
                    {hasEstimate && (
                      <div className="job-bill-line" style={{ color: 'var(--orange-burnt)' }}>
                        <span>Expected Estimate</span>
                        <span className="mono">{formatMoney(currency, Number(job.estimatedCost))}</span>
                      </div>
                    )}
                  </div>
                </div>

                {isAdmin ? (
                  <>
                    <div className="job-pay-methods" role="radiogroup" aria-label="Payment method">
                      {(['UPI', 'CASH', 'CARD'] as PaymentMethod[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          role="radio"
                          aria-checked={paymentMethod === m}
                          className={`job-pay-method-btn ${paymentMethod === m ? 'active' : ''}`}
                          onClick={() => setPaymentMethod(m)}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }}>
                      <button
                        type="button"
                        className="btn-carbon"
                        style={{ height: 44, borderRadius: 12, fontSize: 13 }}
                        disabled={busy}
                        onClick={() => handlePayment('PAID')}
                      >
                        <Check size={15} strokeWidth={2.8} /> Mark Paid ({paymentMethod})
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ height: 44, borderRadius: 12, padding: '0 14px', fontSize: 12.5 }}
                        disabled={busy}
                        onClick={() => handlePayment('UNPAID')}
                      >
                        Unpaid
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--ink-muted)', fontWeight: 600 }}>
                    <span>
                      {job.paymentStatus === 'PAID'
                        ? `Paid${job.paymentMethod ? ` via ${job.paymentMethod}` : ''}`
                        : 'Pending payment'}
                    </span>
                    <span>Owner marks payment</span>
                  </div>
                )}
              </section>
            </>
          ) : innerTab === 'parts' ? (
            <>
              <div className="pill-input-wrap" style={{ flexShrink: 0 }}>
                <Search size={16} className="search-icon" />
                <input
                  className="pill-input search-pill"
                  style={{ background: '#fff' }}
                  placeholder="Search oil, brake pads, chain kit..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="chip-row" style={{ flexShrink: 0 }}>
                {(['ALL', 'PART', 'OIL', 'CONSUMABLE'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`toggle-pill ${catFilter === c ? 'on' : ''}`}
                    style={{ flex: '0 0 auto', height: 32, padding: '0 12px' }}
                    onClick={() => setCatFilter(c)}
                  >
                    {c === 'ALL' ? 'All' : c === 'OIL' ? 'Oils' : c === 'PART' ? 'Parts' : 'Consumables'}
                  </button>
                ))}
              </div>

              <div className="chip-row" style={{ flexShrink: 0 }}>
                {dynamicBrands.map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`chip ${brandFilter.toLowerCase() === b.toLowerCase() ? 'active' : ''}`}
                    onClick={() => setBrandFilter(b)}
                  >
                    {b === 'ALL' ? 'All Brands' : b}
                  </button>
                ))}
              </div>

              <div className="intake-parts-group">
                {visibleParts.length === 0 ? (
                  <div style={{ padding: '20px 14px', textAlign: 'center', fontSize: 13, color: 'var(--ink-muted)' }}>
                    No matching parts found.
                  </div>
                ) : (
                  visibleParts.map((part) => {
                    const isEditing = editingPartId === part.id;
                    const cat = part.category.toUpperCase();
                    const Icon = cat === 'OIL' ? Droplets : cat === 'CONSUMABLE' ? Package : Cog;
                    const addedQty = billQtyByPartId.get(part.id) ?? 0;
                    return (
                      <div key={part.id}>
                        <div className={`intake-parts-group-row ${addedQty > 0 ? 'is-selected' : ''}`}>
                          <div className="intake-part-lead">
                            <div className={`intake-part-icon ${addedQty > 0 ? 'is-active' : ''}`} aria-hidden="true">
                              <Icon size={16} />
                            </div>
                            <div className="intake-part-meta">
                              <strong>{part.name}</strong>
                              <small className="mono">
                                {part.brand} · {formatMoney(currency, Number(part.defaultPrice))}
                                {addedQty > 0 ? ` · In bill ×${addedQty}` : ''}
                              </small>
                            </div>
                          </div>

                          {isAdmin && (
                            <div className="intake-part-actions">
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ width: 32, height: 32, borderRadius: 10 }}
                                aria-label={`Edit price for ${part.name}`}
                                onClick={() => {
                                  if (isEditing) setEditingPartId(null);
                                  else {
                                    setEditingPartId(part.id);
                                    setEditPrice(String(part.defaultPrice));
                                    setUpdateMaster(false);
                                  }
                                }}
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                className={addedQty > 0 ? 'btn-carbon' : 'part-add-pill'}
                                style={addedQty > 0 ? { height: 32, padding: '0 11px', fontSize: 11.5, borderRadius: 999 } : { height: 32, padding: '0 12px', fontSize: 11.5 }}
                                disabled={busy}
                                onClick={() => handleAddPart(part)}
                              >
                                <Plus size={13} />
                                {addedQty > 0 ? '1' : 'Add'}
                              </button>
                            </div>
                          )}
                        </div>

                        {isEditing && (
                          <div className="job-inline-drawer">
                            <div className="part-edit-row">
                              <input
                                className="pill-input mono"
                                type="number"
                                autoFocus
                                min="0"
                                inputMode="numeric"
                                style={{ flex: 1, height: 38, background: '#fff' }}
                                value={editPrice}
                                onChange={(e) => setEditPrice(e.target.value)}
                              />
                              <button
                                type="button"
                                className="btn-carbon"
                                style={{ height: 38, padding: '0 14px', fontSize: 12, borderRadius: 12 }}
                                disabled={busy}
                                onClick={() => handleAddPart(part, Number(editPrice), isAdmin && updateMaster)}
                              >
                                Add @ {currency}
                                {editPrice || 0}
                              </button>
                            </div>
                            {isAdmin ? (
                              <button
                                type="button"
                                className={`toggle-pill ${updateMaster ? 'on' : ''}`}
                                style={{ alignSelf: 'flex-start' }}
                                onClick={() => setUpdateMaster((v) => !v)}
                              >
                                {updateMaster ? '✓ Also update master catalog rate' : 'This bill only (tap to update catalog)'}
                              </button>
                            ) : (
                              <span style={{ fontSize: 11, color: 'var(--ink-muted)', fontWeight: 600 }}>
                                Applies to this bill only (owner approval needed for catalog rate)
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : innerTab === 'invoice' ? (
            <>
              {invoiceNotice && (
                <div className="inv-status-note" role="status">
                  <Check size={14} strokeWidth={2.8} />
                  <span>{invoiceNotice}</span>
                </div>
              )}

              {/* Live Invoice Preview Card */}
              <div className="inv-preview-card">
                <div className="inv-preview-head">
                  <div className="inv-preview-brand">
                    <img src="/mp-logo-mark.svg" alt="Moto Planet" />
                    <div>
                      <strong>{shopInfo.shopName}</strong>
                      <small>{shopInfo.proprietorName} · {shopInfo.phone}</small>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--orange-bright)', letterSpacing: '0.06em' }}>INVOICE</div>
                    <div className="mono" style={{ fontSize: 12.5, fontWeight: 800 }}>#{job.jobCode}</div>
                  </div>
                </div>

                <div className="inv-preview-body">
                  <div className="inv-preview-grid">
                    <div>
                      <span>Billed To</span>
                      <strong>{job.customerName}</strong>
                      <small className="mono">{job.customerPhone || '-'}</small>
                    </div>
                    <div>
                      <span>Vehicle</span>
                      <strong>{job.vehicleLabel ?? 'Motorcycle'}</strong>
                      <small className="mono">{job.plateNumber ?? job.jobCode}</small>
                    </div>
                  </div>

                  <div className="intake-parts-group">
                    {job.items.length === 0 ? (
                      <div style={{ padding: '12px 14px', fontSize: 12, color: 'var(--ink-muted)', textAlign: 'center' }}>
                        Add parts or labor in the Bill tab to itemize this invoice.
                      </div>
                    ) : (
                      job.items.slice(0, 6).map((item) => (
                        <div key={item.id} className="intake-parts-group-row" style={{ padding: '9px 12px' }}>
                          <div className="intake-part-meta">
                            <strong style={{ fontSize: 12.5 }}>{item.label}</strong>
                            <small className="mono">
                              {item.itemType} · {formatMoney(currency, Number(item.unitPrice))} × {item.quantity}
                            </small>
                          </div>
                          <span className="mono" style={{ fontSize: 12.5, fontWeight: 800 }}>
                            {formatMoney(currency, Number(item.lineTotal))}
                          </span>
                        </div>
                      ))
                    )}
                    {job.items.length > 6 && (
                      <div style={{ padding: '7px 12px', fontSize: 11.5, color: 'var(--ink-muted)', borderBottom: '1px solid var(--border)' }}>
                        +{job.items.length - 6} more items included in exported PDF &amp; photo
                      </div>
                    )}
                    <div className="job-bill-breakdown">
                      <div className="job-bill-line">
                        <span>Parts</span>
                        <span className="mono">{formatMoney(currency, partsSum)}</span>
                      </div>
                      <div className="job-bill-line">
                        <span>Labor</span>
                        <span className="mono">{formatMoney(currency, laborSum)}</span>
                      </div>
                      {discountAmount > 0 && (
                        <div className="job-bill-line" style={{ color: '#166534' }}>
                          <span>Discount</span>
                          <span className="mono">-{formatMoney(currency, discountAmount)}</span>
                        </div>
                      )}
                      {gstAmount > 0 && (
                        <div className="job-bill-line">
                          <span>GST{shopInfo.gstPercent > 0 ? ` (${shopInfo.gstPercent}%)` : ''}</span>
                          <span className="mono">{formatMoney(currency, gstAmount)}</span>
                        </div>
                      )}
                      <div className="job-bill-line is-total">
                        <span>Grand Total · {job.paymentStatus}</span>
                        <span className="mono">{formatMoney(currency, totalBill)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Optional Proof / Service Photos (attached to PDF page 2 + Photo share) */}
              <section className="job-section-card">
                <div className="job-section-head">
                  <span className="job-section-title">Service Photos</span>
                  <span className="badge badge-muted">{invoicePhotos.length}/6 Optional</span>
                </div>
                <div className="inv-photo-grid">
                  {invoicePhotos.map((p) => (
                    <div key={p.id} className="inv-photo-tile">
                      <img src={p.dataUrl} alt={p.name} />
                      <button
                        type="button"
                        className="inv-photo-remove"
                        aria-label={`Remove ${p.name}`}
                        onClick={() => setInvoicePhotos((prev) => prev.filter((x) => x.id !== p.id))}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                  {invoicePhotos.length < 6 && (
                    <button
                      type="button"
                      className="inv-photo-add"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <Camera size={18} />
                      <span>Add Photo</span>
                    </button>
                  )}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  Attach old part, odometer, or finished bike photos — included as page 2 in the PDF and attached when sharing the bill photo.
                </div>
              </section>

              {/* Export & Share Actions */}
              <section className="job-section-card">
                <div className="job-section-head">
                  <span className="job-section-title">Send or Download</span>
                </div>
                <div className="inv-action-grid">
                  <button
                    type="button"
                    className="inv-action-btn primary"
                    disabled={invoiceBusy !== null}
                    onClick={handleDownloadPdf}
                  >
                    <Download size={15} />
                    {invoiceBusy === 'pdf' ? 'Building...' : 'Download PDF'}
                  </button>
                  <button
                    type="button"
                    className="inv-action-btn"
                    disabled={invoiceBusy !== null}
                    onClick={handleDownloadPhoto}
                  >
                    <ImageIcon size={15} />
                    {invoiceBusy === 'png' ? 'Rendering...' : 'Save Bill Photo'}
                  </button>
                  <button
                    type="button"
                    className="inv-action-btn wa"
                    disabled={invoiceBusy !== null}
                    onClick={() => handleShareInvoice('pdf')}
                  >
                    <Share2 size={15} />
                    {invoiceBusy === 'share-pdf' ? 'Sharing...' : 'Share PDF'}
                  </button>
                  <button
                    type="button"
                    className="inv-action-btn wa"
                    disabled={invoiceBusy !== null}
                    onClick={() => handleShareInvoice('png')}
                  >
                    <MessageCircle size={15} />
                    {invoiceBusy === 'share-png' ? 'Sharing...' : 'Share Photo'}
                  </button>
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                  On mobile, Share opens WhatsApp directly with the file attached. On desktop browsers, the file downloads automatically and opens the customer&apos;s WhatsApp chat ready to attach.
                </div>
              </section>
            </>
          ) : (
            <>
              {/* Work Requested / Check-In Notes */}
              <section className="job-section-card">
                <div className="job-section-head">
                  <span className="job-section-title">Work Requested</span>
                  <span className="badge badge-muted">{job.jobType.replace(/_/g, ' ')}</span>
                </div>
                <div className="job-notes-text">{job.description?.trim() ? job.description : job.title}</div>
                <div className="job-meta-strip">
                  {job.assignedMechanicName && (
                    <span className="job-meta-chip">
                      <User size={13} /> {job.assignedMechanicName}
                    </span>
                  )}
                  {job.promisedAt && (
                    <span className="job-meta-chip">
                      <Clock size={13} /> ETA{' '}
                      {new Date(job.promisedAt).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                  {job.customerPhone && (
                    <span className="job-meta-chip mono">
                      <Phone size={13} /> {job.customerPhone}
                    </span>
                  )}
                </div>
              </section>

              {/* Estimated Delivery (ETA) & Extend Time */}
              <section className="job-section-card">
                <div className="job-section-head">
                  <span className="job-section-title">Delivery ETA</span>
                  {isJobOverdue ? (
                    <span className="badge badge-danger">
                      <AlertTriangle size={11} /> Overdue {formatOverdue(overdueMinutes)}
                    </span>
                  ) : job.promisedAt ? (
                    <span className="badge badge-muted mono">
                      {new Date(job.promisedAt).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                  ) : (
                    <span className="badge badge-muted">Not set</span>
                  )}
                </div>

                <div className="overdue-extend-chips">
                  {([
                    ['+30m', () => new Date(Math.max(Date.now(), job.promisedAt ? new Date(job.promisedAt).getTime() : Date.now()) + 30 * 60000).toISOString()],
                    ['+1 hr', () => new Date(Math.max(Date.now(), job.promisedAt ? new Date(job.promisedAt).getTime() : Date.now()) + 60 * 60000).toISOString()],
                    ['+2 hrs', () => new Date(Math.max(Date.now(), job.promisedAt ? new Date(job.promisedAt).getTime() : Date.now()) + 120 * 60000).toISOString()],
                    ['Tomorrow 11 AM', () => {
                      const d = new Date();
                      d.setDate(d.getDate() + 1);
                      d.setHours(11, 0, 0, 0);
                      return d.toISOString();
                    }],
                  ] as const).map(([label, makeIso]) => (
                    <button
                      key={label}
                      type="button"
                      className="overdue-extend-pill"
                      disabled={busy}
                      onClick={() => void handleExtendEta(makeIso())}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="eta-custom-row">
                  <input
                    type="datetime-local"
                    className="pill-input"
                    style={{ height: 40, fontSize: 12.5 }}
                    value={customEtaInput}
                    onChange={(e) => setCustomEtaInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-carbon"
                    style={{ height: 40, padding: '0 14px', fontSize: 12, borderRadius: 12 }}
                    disabled={busy || !customEtaInput}
                    onClick={() => void handleExtendEta(new Date(customEtaInput).toISOString())}
                  >
                    Update ETA
                  </button>
                </div>

                <label className="send-chooser-toggle" style={{ padding: '7px 10px' }}>
                  <input
                    type="checkbox"
                    checked={notifyEtaWhatsapp}
                    onChange={(e) => setNotifyEtaWhatsapp(e.target.checked)}
                  />
                  <span>Also open WhatsApp to inform customer</span>
                </label>
              </section>

              {/* Repair Stage Selector */}
              <section className="job-section-card">
                <div className="job-section-head">
                  <span className="job-section-title">Repair Stage</span>
                  <span className={`status-dot-pill ${currentMeta.pillCls}`}>
                    <span className="s-dot" />
                    {currentMeta.label}
                  </span>
                </div>
                <div className="job-stage-grid" role="radiogroup" aria-label="Repair stage">
                  {STATUS_META.map((stage) => {
                    const active = job.status === stage.value;
                    return (
                      <button
                        key={stage.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`job-stage-pill ${active ? 'active' : ''}`}
                        disabled={busy}
                        onClick={() => handleStatus(stage.value)}
                      >
                        <span className="job-stage-pill-lead">
                          <span className="job-stage-dot" style={{ background: active ? '#ff7a1a' : stage.dot }} />
                          <span>{stage.label}</span>
                        </span>
                        {active && <Check size={14} strokeWidth={3} />}
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>

        {/* Sticky Standard Action Bar */}
        <footer className="sticky-detail-bar">
          {job.customerPhone && (
            <a
              href={`tel:${job.customerPhone}`}
              className="job-bar-icon-btn"
              aria-label={`Call ${job.customerName}`}
            >
              <Phone size={18} />
            </a>
          )}
          <button
            type="button"
            className="job-bar-wa-btn"
            disabled={busy}
            onClick={handleWhatsAppOnly}
            aria-label="Send WhatsApp update"
          >
            <MessageCircle size={19} />
          </button>
          {isAdmin ? (
            <button
              type="button"
              className="btn-primary"
              style={{ flex: 1, borderRadius: 14 }}
              disabled={busy || invoiceBusy !== null}
              onClick={openSendBillChooser}
            >
              {job.status === 'DELIVERED' ? 'Send Final Bill' : 'Deliver & Send Bill'}
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              style={{ flex: 1, borderRadius: 14 }}
              disabled={busy}
              onClick={handleWhatsAppOnly}
            >
              Send Status Update
            </button>
          )}
        </footer>

        {/* Send Final Bill Format Chooser Overlay */}
        {showSendChooser && (
          <div className="send-chooser-backdrop" onClick={() => !busy && setShowSendChooser(false)}>
            <div className="send-chooser-sheet" role="dialog" aria-modal="true" aria-label="Choose invoice format" onClick={(e) => e.stopPropagation()}>
              <div className="send-chooser-head">
                <div>
                  <strong>{job.status === 'DELIVERED' ? 'Send Final Bill' : 'Deliver & Send Bill'}</strong>
                  <small className="mono">
                    #{job.jobCode} · {formatMoney(currency, totalBill)} · {job.paymentStatus}
                  </small>
                </div>
                <button
                  type="button"
                  className="circle-btn"
                  style={{ width: 32, height: 32 }}
                  disabled={busy}
                  onClick={() => setShowSendChooser(false)}
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>

              {job.status !== 'DELIVERED' && (
                <label className="send-chooser-toggle">
                  <input
                    type="checkbox"
                    checked={markDeliveredOnSend}
                    disabled={busy}
                    onChange={(e) => setMarkDeliveredOnSend(e.target.checked)}
                  />
                  <span>Mark bike as <strong>Delivered</strong> now</span>
                </label>
              )}

              <div className="send-chooser-list">
                <button
                  type="button"
                  className="send-option-row is-primary"
                  disabled={busy || invoiceBusy !== null}
                  onClick={() => void handleSendBillOption('pdf')}
                >
                  <div className="send-option-icon is-dark">
                    <FileText size={18} />
                  </div>
                  <div className="send-option-text">
                    <strong>{invoiceBusy === 'share-pdf' ? 'Generating PDF...' : 'Send as PDF Invoice'}</strong>
                    <small>
                      Professional A4 invoice
                      {invoicePhotos.length > 0 ? ` + ${invoicePhotos.length} service ${invoicePhotos.length === 1 ? 'photo' : 'photos'}` : ''}
                    </small>
                  </div>
                  <ChevronRight size={16} />
                </button>

                <button
                  type="button"
                  className="send-option-row"
                  disabled={busy || invoiceBusy !== null}
                  onClick={() => void handleSendBillOption('png')}
                >
                  <div className="send-option-icon is-orange">
                    <ImageIcon size={18} />
                  </div>
                  <div className="send-option-text">
                    <strong>{invoiceBusy === 'share-png' ? 'Rendering Photo...' : 'Send as Bill Photo (PNG)'}</strong>
                    <small>
                      Crisp WhatsApp receipt image
                      {invoicePhotos.length > 0 ? ` + ${invoicePhotos.length} ${invoicePhotos.length === 1 ? 'photo' : 'photos'}` : ''}
                    </small>
                  </div>
                  <ChevronRight size={16} />
                </button>

                <button
                  type="button"
                  className="send-option-row"
                  disabled={busy || invoiceBusy !== null}
                  onClick={() => void handleSendBillOption('whatsapp')}
                >
                  <div className="send-option-icon is-green">
                    <MessageCircle size={18} />
                  </div>
                  <div className="send-option-text">
                    <strong>{invoiceBusy === 'wa' ? 'Opening WhatsApp...' : 'WhatsApp Message Only'}</strong>
                    <small>Itemized text summary with live tracking link</small>
                  </div>
                  <ChevronRight size={16} />
                </button>
              </div>

              <div className="send-chooser-foot">
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ height: 36, fontSize: 12, flex: 1 }}
                  disabled={busy}
                  onClick={() => photoInputRef.current?.click()}
                >
                  <Camera size={14} />
                  {invoicePhotos.length > 0 ? `Photos (${invoicePhotos.length}/6)` : 'Attach Photos'}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ height: 36, fontSize: 12 }}
                  disabled={busy || invoiceBusy !== null}
                  onClick={() => void handleDownloadPdf()}
                >
                  <Download size={14} /> PDF
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ height: 36, fontSize: 12 }}
                  disabled={busy || invoiceBusy !== null}
                  onClick={() => void handleDownloadPhoto()}
                >
                  <Download size={14} /> PNG
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

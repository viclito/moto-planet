import { useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Minus,
  Package,
  Plus,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import {
  markRequestArrived,
  type MechanicDto,
  type PackageDto,
  type PartDto,
  type ServiceJobDto,
  type ServiceRequestDto,
} from '../net/motoNet';

interface BikeArrivedModalProps {
  token: string;
  request: ServiceRequestDto;
  mechanics: MechanicDto[];
  parts: PartDto[];
  packages: PackageDto[];
  currency: string;
  onClose: () => void;
  onCheckedIn: (request: ServiceRequestDto, job: ServiceJobDto) => void;
}

const QUICK_NOTE_CHIPS = [
  'Engine oil change',
  'Brake noise / pads',
  'Chain tight & lube',
  'Clutch play check',
  'Battery / self-start',
  'Fork oil seal leak',
];

function toLocalDateTimeInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function addHoursInput(hours: number): string {
  return toLocalDateTimeInput(new Date(Date.now() + hours * 3600000));
}

function tomorrow11Input(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(11, 0, 0, 0);
  return toLocalDateTimeInput(d);
}

export function BikeArrivedModal({
  token,
  request,
  mechanics,
  parts,
  packages,
  currency,
  onClose,
  onCheckedIn,
}: BikeArrivedModalProps) {
  const [plateNumber, setPlateNumber] = useState(request.plateNumber ?? '');
  const [mileageKm, setMileageKm] = useState('');
  const [assignedMechanic, setAssignedMechanic] = useState(
    mechanics[0]?.name ?? 'J. Vigin (Owner)'
  );
  const [promisedLocal, setPromisedLocal] = useState(() => addHoursInput(3));
  const [notes, setNotes] = useState(request.complaints);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(request.packageId ?? null);
  const [selectedParts, setSelectedParts] = useState<{ part: PartDto; quantity: number }[]>([]);
  const [partQuery, setPartQuery] = useState('');
  const [partBrandFilter, setPartBrandFilter] = useState<'BIKE' | 'ALL'>('BIKE');
  const [showPartsBrowser, setShowPartsBrowser] = useState(false);
  const [estimatedCost, setEstimatedCost] = useState('');
  const [saveModelToCatalog, setSaveModelToCatalog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredPackages = useMemo(() => {
    const bikeBrand = request.make.trim().toLowerCase();
    return packages.filter((pkg) => {
      const b = pkg.brand.trim().toLowerCase();
      return b === bikeBrand || b === 'universal' || b === 'all' || pkg.id === request.packageId;
    });
  }, [packages, request.make, request.packageId]);

  const filteredParts = useMemo(() => {
    const bikeBrand = request.make.trim().toLowerCase();
    const q = partQuery.trim().toLowerCase();
    return parts.filter((p) => {
      const matchBrand =
        partBrandFilter === 'ALL' ||
        p.brand.trim().toLowerCase() === bikeBrand ||
        p.brand.trim().toUpperCase() === 'UNIVERSAL';
      const matchQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchBrand && matchQ;
    });
  }, [parts, partBrandFilter, request.make, partQuery]);

  const selectedPkgTotal = useMemo(() => {
    const found = filteredPackages.find((p) => p.id === selectedPackageId);
    return found ? Number(found.totalPrice) : 0;
  }, [filteredPackages, selectedPackageId]);

  const selectedPartsTotal = useMemo(
    () => selectedParts.reduce((sum, sp) => sum + Number(sp.part.defaultPrice) * sp.quantity, 0),
    [selectedParts]
  );

  const combinedTotal = selectedPkgTotal + selectedPartsTotal;

  function appendNoteChip(chip: string) {
    setNotes((prev) => {
      const cur = prev.trim();
      if (!cur) return chip;
      if (cur.toLowerCase().includes(chip.toLowerCase())) return cur;
      return `${cur}\n• ${chip}`;
    });
  }

  function addPart(part: PartDto) {
    setSelectedParts((prev) => {
      const idx = prev.findIndex((x) => x.part.id === part.id);
      if (idx === -1) return [...prev, { part, quantity: 1 }];
      const next = [...prev];
      next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
      return next;
    });
  }

  function changeQty(partId: string, delta: number) {
    setSelectedParts((prev) =>
      prev
        .map((x) => (x.part.id === partId ? { ...x, quantity: x.quantity + delta } : x))
        .filter((x) => x.quantity > 0)
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanPlate = plateNumber.trim().toUpperCase();
    if (!cleanPlate) {
      setError('Enter the bike registration plate number to check it in.');
      return;
    }

    const promisedAt = promisedLocal ? new Date(promisedLocal).toISOString() : null;
    const estNum = estimatedCost.trim() ? Number(estimatedCost) : null;
    if (estNum !== null && (!Number.isFinite(estNum) || estNum < 0)) {
      setError('Enter a valid non-negative estimated amount.');
      return;
    }

    const cleanNotes = notes.trim();
    setBusy(true);
    try {
      const res = await markRequestArrived(token, request.id, {
        plateNumber: cleanPlate,
        mileageKm: mileageKm.trim() ? Math.max(0, Math.floor(Number(mileageKm) || 0)) : undefined,
        assignedMechanicLabel: assignedMechanic,
        promisedAt,
        estimatedCost: estNum,
        packageId: selectedPackageId,
        clearPackage: selectedPackageId === null,
        description: cleanNotes || undefined,
        initialParts: selectedParts.map((sp) => ({
          partItemId: sp.part.id,
          quantity: sp.quantity,
        })),
        saveModelToCatalog: request.modelInCatalog === false ? saveModelToCatalog : undefined,
      });
      onCheckedIn(res.request, res.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check in bike.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="detail-sheet arrived-sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label="Bike Arrived Inspection and Check-In"
      >
        {/* Pinned Header */}
        <div className="arrived-pinned-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span className="badge badge-teal mono">{request.requestCode}</span>
              <span className="badge badge-muted">{request.bikeLabel}</span>
            </div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Bike Arrived — Inspect &amp; Check In</h3>
          </div>
          <button
            type="button"
            className="circle-btn"
            style={{ width: 36, height: 36 }}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Inspection Body */}
        <div className="detail-scroll">
          <div className="req-arrived-summary">
            <strong>{request.customerName} · {request.customerPhone}</strong>
            <span>
              Requested:{' '}
              {new Date(request.expectedArrivalAt).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
              })}
              {request.arrivalSlot ? ` · ${request.arrivalSlot}` : ''}
            </span>
            {request.existingCustomer && (
              <div className="req-returning-strip">
                <CheckCircle2 size={13} />
                <span>
                  Returning customer: <strong>{request.existingCustomer.customerName}</strong> (
                  {request.existingCustomer.matchedBy === 'BOTH'
                    ? 'mobile & plate'
                    : request.existingCustomer.matchedBy === 'PLATE'
                      ? 'plate'
                      : 'mobile'}
                  {request.existingCustomer.visitCount > 0
                    ? ` · ${request.existingCustomer.visitCount} prior ${request.existingCustomer.visitCount === 1 ? 'visit' : 'visits'}`
                    : ''}
                  )
                </span>
              </div>
            )}
          </div>

          {request.modelInCatalog === false && (
            <label className="req-save-model-check">
              <input
                type="checkbox"
                checked={saveModelToCatalog}
                onChange={(e) => setSaveModelToCatalog(e.target.checked)}
              />
              <span>
                <strong>Save &ldquo;{request.bikeLabel}&rdquo; to Bike Catalog</strong>
                <small>Unchecked keeps this as a one-time entry without adding it to the dropdown list.</small>
              </span>
            </label>
          )}

          {error && <div className="error-banner" role="alert"><span>{error}</span></div>}

          {/* Plate & Odometer */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
            <div className="field-group">
              <label htmlFor="arrived-plate">Registration Plate *</label>
              <input
                id="arrived-plate"
                className="pill-input mono"
                placeholder="TN 74 AB 1234"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
                autoFocus={!request.plateNumber}
                required
              />
            </div>
            <div className="field-group">
              <label htmlFor="arrived-km">Odometer (km)</label>
              <input
                id="arrived-km"
                className="pill-input mono"
                type="number"
                min={0}
                placeholder="Optional"
                value={mileageKm}
                onChange={(e) => setMileageKm(e.target.value)}
              />
            </div>
          </div>

          {/* Inspection Notes (Editable) */}
          <div className="field-group">
            <label htmlFor="arrived-notes" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <ClipboardList size={14} color="var(--orange-burnt)" />
              Inspection &amp; Problem Notes
            </label>
            <textarea
              id="arrived-notes"
              className="pill-textarea"
              rows={3}
              placeholder="Examine the bike and record complaints or extra findings..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              style={{ minHeight: 78, borderRadius: 16 }}
            />
            <div className="chip-row" style={{ marginTop: 4 }}>
              {QUICK_NOTE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="chip"
                  onClick={() => appendNoteChip(chip)}
                >
                  + {chip}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Service Package */}
          {filteredPackages.length > 0 && (
            <div className="field-group">
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Package size={14} color="var(--orange-burnt)" />
                Service Package (Optional)
              </label>
              <div className="arrived-pkg-list">
                <button
                  type="button"
                  className={`arrived-pkg-row ${selectedPackageId === null ? 'is-selected' : ''}`}
                  onClick={() => setSelectedPackageId(null)}
                >
                  <span className="arrived-pkg-radio" aria-hidden="true" />
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <strong>No Package</strong>
                    <small>Add individual parts or labor only</small>
                  </div>
                </button>
                {filteredPackages.map((pkg) => {
                  const active = selectedPackageId === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      className={`arrived-pkg-row ${active ? 'is-selected' : ''}`}
                      onClick={() => setSelectedPackageId(pkg.id)}
                    >
                      <span className="arrived-pkg-radio" aria-hidden="true" />
                      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <strong>{pkg.name}</strong>
                        <small>
                          {pkg.brand} · {pkg.items.length} items
                        </small>
                      </div>
                      <span className="mono" style={{ fontWeight: 800, fontSize: 13 }}>
                        {currency}{Number(pkg.totalPrice).toFixed(0)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optional Parts Needed */}
          <div className="field-group">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <label style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Wrench size={14} color="var(--orange-burnt)" />
                Parts Needed (Optional)
              </label>
              <button
                type="button"
                className="chip"
                onClick={() => setShowPartsBrowser((v) => !v)}
              >
                {showPartsBrowser ? 'Hide Parts List' : `+ Add Parts (${parts.length})`}
              </button>
            </div>

            {selectedParts.length > 0 && (
              <div className="intake-parts-group">
                {selectedParts.map(({ part, quantity }) => (
                  <div key={part.id} className="intake-parts-group-row is-selected">
                    <div className="intake-part-lead">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{part.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          {part.brand} · {currency}{Number(part.defaultPrice).toFixed(0)} each
                        </div>
                      </div>
                    </div>
                    <div className="arrived-qty-wrap">
                      <button
                        type="button"
                        className="arrived-qty-btn"
                        aria-label={`Decrease ${part.name}`}
                        onClick={() => changeQty(part.id, -1)}
                      >
                        <Minus size={13} />
                      </button>
                      <span className="mono" style={{ minWidth: 18, textAlign: 'center', fontWeight: 800, fontSize: 13 }}>
                        {quantity}
                      </span>
                      <button
                        type="button"
                        className="arrived-qty-btn"
                        aria-label={`Increase ${part.name}`}
                        onClick={() => changeQty(part.id, 1)}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="intake-parts-subtotal">
                  <span>Parts Subtotal</span>
                  <strong className="mono">{currency}{selectedPartsTotal.toFixed(0)}</strong>
                </div>
              </div>
            )}

            {showPartsBrowser && (
              <div className="arrived-parts-browser">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div className="pill-input-wrap" style={{ flex: 1, minWidth: 150 }}>
                    <Search size={15} className="search-icon" />
                    <input
                      className="pill-input search-pill"
                      style={{ height: 38, fontSize: 13 }}
                      placeholder="Search parts..."
                      value={partQuery}
                      onChange={(e) => setPartQuery(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className={`chip ${partBrandFilter === 'BIKE' ? 'active' : ''}`}
                      onClick={() => setPartBrandFilter('BIKE')}
                    >
                      {request.make}
                    </button>
                    <button
                      type="button"
                      className={`chip ${partBrandFilter === 'ALL' ? 'active' : ''}`}
                      onClick={() => setPartBrandFilter('ALL')}
                    >
                      All
                    </button>
                  </div>
                </div>

                <div className="arrived-parts-scroll">
                  {filteredParts.length === 0 ? (
                    <div style={{ padding: 14, textAlign: 'center', fontSize: 12.5, color: 'var(--ink-muted)' }}>
                      No matching parts found.
                    </div>
                  ) : (
                    filteredParts.map((part) => {
                      const chosen = selectedParts.find((sp) => sp.part.id === part.id);
                      return (
                        <div key={part.id} className={`intake-parts-group-row ${chosen ? 'is-selected' : ''}`}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{part.name}</div>
                            <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                              {part.brand} · {part.category} ·{' '}
                              <span className="mono">{currency}{Number(part.defaultPrice).toFixed(0)}</span>
                            </div>
                          </div>
                          {chosen ? (
                            <div className="arrived-qty-wrap">
                              <button
                                type="button"
                                className="arrived-qty-btn"
                                onClick={() => changeQty(part.id, -1)}
                                aria-label={`Remove ${part.name}`}
                              >
                                <Minus size={13} />
                              </button>
                              <span className="mono" style={{ minWidth: 18, textAlign: 'center', fontWeight: 800, fontSize: 12.5 }}>
                                {chosen.quantity}
                              </span>
                              <button
                                type="button"
                                className="arrived-qty-btn"
                                onClick={() => changeQty(part.id, 1)}
                                aria-label={`Add ${part.name}`}
                              >
                                <Plus size={13} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="chip"
                              style={{ height: 30, padding: '0 10px' }}
                              onClick={() => addPart(part)}
                            >
                              + Add
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Assign Mechanic & Est Cost */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 10 }}>
            <div className="field-group">
              <label htmlFor="arrived-mech">Assign Mechanic</label>
              <select
                id="arrived-mech"
                className="pill-select"
                value={assignedMechanic}
                onChange={(e) => setAssignedMechanic(e.target.value)}
              >
                {mechanics.length === 0 ? (
                  <option value="J. Vigin (Owner)">J. Vigin (Owner)</option>
                ) : (
                  mechanics.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="arrived-est">
                Est. Cost ({currency})
              </label>
              <input
                id="arrived-est"
                className="pill-input mono"
                type="number"
                min={0}
                placeholder={combinedTotal > 0 ? String(Math.round(combinedTotal)) : 'Optional'}
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
              />
            </div>
          </div>

          {combinedTotal > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--ink-muted)', fontWeight: 600 }}>
                Package + parts total:{' '}
                <strong className="mono" style={{ color: 'var(--ink)' }}>
                  {currency}{combinedTotal.toFixed(0)}
                </strong>
              </span>
              <button
                type="button"
                className="chip"
                onClick={() => setEstimatedCost(String(Math.round(combinedTotal)))}
              >
                Use {currency}{Math.round(combinedTotal)}
              </button>
            </div>
          )}

          {/* Promised Delivery Time */}
          <div className="field-group">
            <label>Promised Delivery Time (ETA)</label>
            <div className="chip-row">
              <button type="button" className="chip" onClick={() => setPromisedLocal(addHoursInput(2))}>
                <Clock size={12} style={{ marginRight: 4 }} />+2 hrs
              </button>
              <button type="button" className="chip" onClick={() => setPromisedLocal(addHoursInput(4))}>
                +4 hrs
              </button>
              <button type="button" className="chip" onClick={() => setPromisedLocal(tomorrow11Input())}>
                <Calendar size={12} style={{ marginRight: 4 }} />Tomorrow 11 AM
              </button>
            </div>
            <input
              type="datetime-local"
              className="pill-input mono"
              value={promisedLocal}
              onChange={(e) => setPromisedLocal(e.target.value)}
            />
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="arrived-sticky-foot">
          <button
            type="submit"
            className="btn-primary"
            style={{ width: '100%', background: 'var(--orange-bright)', color: '#141414' }}
            disabled={busy}
          >
            <CheckCircle2 size={17} />
            {busy ? 'Checking in...' : 'Check In to Floor Stack'}
          </button>
        </div>
      </form>
    </div>
  );
}

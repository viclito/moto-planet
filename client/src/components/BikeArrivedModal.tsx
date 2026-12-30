import { useState, type FormEvent } from 'react';
import { Calendar, CheckCircle2, Clock, X } from 'lucide-react';
import {
  markRequestArrived,
  type MechanicDto,
  type ServiceJobDto,
  type ServiceRequestDto,
} from '../net/motoNet';

interface BikeArrivedModalProps {
  token: string;
  request: ServiceRequestDto;
  mechanics: MechanicDto[];
  currency: string;
  onClose: () => void;
  onCheckedIn: (request: ServiceRequestDto, job: ServiceJobDto) => void;
}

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
  const [estimatedCost, setEstimatedCost] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

    setBusy(true);
    try {
      const res = await markRequestArrived(token, request.id, {
        plateNumber: cleanPlate,
        mileageKm: mileageKm.trim() ? Math.max(0, Math.floor(Number(mileageKm) || 0)) : undefined,
        assignedMechanicLabel: assignedMechanic,
        promisedAt,
        estimatedCost: estNum,
        packageId: request.packageId,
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
        className="detail-sheet"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label="Bike Arrived Check-In"
      >
        <div className="detail-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="badge badge-teal mono" style={{ marginBottom: 4 }}>
                {request.requestCode}
              </span>
              <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>Bike Arrived — Check In</h3>
            </div>
            <button type="button" className="circle-btn" style={{ width: 36, height: 36 }} onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>

          <div className="req-arrived-summary">
            <strong>{request.bikeLabel}</strong>
            <span>{request.customerName} · {request.customerPhone}</span>
            <p>{request.complaints}</p>
            {request.packageName && (
              <span className="badge badge-muted">Package: {request.packageName}</span>
            )}
          </div>

          {error && <div className="error-banner" role="alert"><span>{error}</span></div>}

          <div className="field-group">
            <label htmlFor="arrived-plate">Registration Plate Number *</label>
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

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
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
            <div className="field-group">
              <label htmlFor="arrived-est">Est. Cost ({currency})</label>
              <input
                id="arrived-est"
                className="pill-input mono"
                type="number"
                min={0}
                placeholder="Optional"
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
              />
            </div>
          </div>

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

          <button
            type="submit"
            className="btn-primary"
            style={{ width: '100%', background: 'var(--orange-bright)', color: '#141414', marginTop: 4 }}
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

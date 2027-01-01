import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  MessageCircle,
  Search,
} from 'lucide-react';
import {
  apiUrl,
  checkCustomerByPhoneOrPlate,
  fetchPublicShop,
  submitPublicBooking,
  toWhatsappDigits,
  type CreateBookingResponse,
  type CustomerCheckDto,
  type PublicShopDto,
} from '../api';

interface BookPageProps {
  onNavigate: (path: string) => void;
}

const DEFAULT_BRANDS = ['KTM', 'Yamaha', 'Bajaj', 'Honda', 'TVS', 'Hero'];
const QUICK_COMPLAINTS = [
  'General Service',
  'Oil Change',
  'Brake Issue',
  'Chain / Sprocket',
  'Engine Noise',
  'Electrical',
  'Clutch Play',
  'Tyre / Puncture',
];

const ARRIVAL_SLOTS = [
  { label: 'Morning (9 AM – 12 PM)', hour: 10 },
  { label: 'Afternoon (12 PM – 4 PM)', hour: 14 },
  { label: 'Evening (4 PM – 7 PM)', hour: 17 },
] as const;

function localDateInput(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function BookPage({ onNavigate }: BookPageProps) {
  const [shop, setShop] = useState<PublicShopDto | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [brand, setBrand] = useState('KTM');
  const [customBrand, setCustomBrand] = useState('');
  const [selectedModelOption, setSelectedModelOption] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [customerCheck, setCustomerCheck] = useState<CustomerCheckDto | null>(null);
  const [checkingCustomer, setCheckingCustomer] = useState(false);
  const [selectedComplaints, setSelectedComplaints] = useState<string[]>([]);
  const [complaintNote, setComplaintNote] = useState('');
  const [packageId, setPackageId] = useState<string>('');
  const [arrivalDate, setArrivalDate] = useState(() => localDateInput(0));
  const [slotLabel, setSlotLabel] = useState<string>(ARRIVAL_SLOTS[0].label);
  const [honeypot, setHoneypot] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<CreateBookingResponse | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchPublicShop()
      .then((data) => {
        setShop(data);
        if (data.brands.length > 0) setBrand(data.brands[0]);
      })
      .catch(() => {});
  }, []);

  const brands = useMemo(() => {
    const merged = [...(shop?.brands ?? DEFAULT_BRANDS)];
    for (const d of DEFAULT_BRANDS) {
      if (!merged.some((b) => b.toLowerCase() === d.toLowerCase())) merged.push(d);
    }
    return merged;
  }, [shop]);

  const effectiveBrand = brand === 'OTHER' ? customBrand.trim() : brand;

  const brandModels = useMemo(() => {
    const all = shop?.models ?? [];
    const target = effectiveBrand.toLowerCase();
    if (!target || brand === 'OTHER') return [];
    return all
      .filter((m) => m.brand.trim().toLowerCase() === target)
      .map((m) => m.modelName.trim());
  }, [shop, effectiveBrand, brand]);

  const usingCustomModelInput =
    brand === 'OTHER' || brandModels.length === 0 || selectedModelOption === '__OTHER__';
  const effectiveModel = usingCustomModelInput ? customModel.trim() : selectedModelOption.trim();

  // Reset dropdown selection when user switches brand (unless it still exists in the new brand list)
  useEffect(() => {
    if (
      selectedModelOption &&
      selectedModelOption !== '__OTHER__' &&
      !brandModels.some((m) => m.toLowerCase() === selectedModelOption.toLowerCase())
    ) {
      setSelectedModelOption('');
    }
  }, [brandModels, selectedModelOption]);

  // Privacy-safe returning customer lookup using mobile number or plate number
  useEffect(() => {
    const phoneDigits = customerPhone.replace(/\D/g, '');
    const plateKey = plateNumber.replace(/[^a-zA-Z0-9]/g, '');
    if (phoneDigits.length < 10 && plateKey.length < 6) {
      setCustomerCheck(null);
      setCheckingCustomer(false);
      return;
    }
    let cancelled = false;
    setCheckingCustomer(true);
    const timer = window.setTimeout(() => {
      checkCustomerByPhoneOrPlate({
        phone: phoneDigits.length >= 10 ? customerPhone.trim() : undefined,
        plateNumber: plateKey.length >= 6 ? plateNumber.trim() : undefined,
      })
        .then((res) => {
          if (!cancelled) setCustomerCheck(res);
        })
        .catch(() => {
          if (!cancelled) setCustomerCheck(null);
        })
        .finally(() => {
          if (!cancelled) setCheckingCustomer(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [customerPhone, plateNumber]);

  function applyMatchedBike(make: string, modelName: string) {
    const knownBrand = brands.find((b) => b.toLowerCase() === make.trim().toLowerCase());
    if (knownBrand) {
      setBrand(knownBrand);
      setCustomBrand('');
    } else {
      setBrand('OTHER');
      setCustomBrand(make.trim());
    }
    const matchingModel = (shop?.models ?? []).find(
      (m) =>
        m.brand.trim().toLowerCase() === make.trim().toLowerCase() &&
        m.modelName.trim().toLowerCase() === modelName.trim().toLowerCase()
    );
    if (matchingModel && knownBrand) {
      setSelectedModelOption(matchingModel.modelName);
      setCustomModel('');
    } else {
      setSelectedModelOption('__OTHER__');
      setCustomModel(modelName.trim());
    }
  }

  const matchingPackages = useMemo(() => {
    const all = shop?.packages ?? [];
    const target = effectiveBrand.toLowerCase();
    return all.filter((p) => {
      const b = p.brand.toLowerCase();
      return !target || b === 'universal' || b === 'all' || b === target;
    });
  }, [shop, effectiveBrand]);

  useEffect(() => {
    if (packageId && !matchingPackages.some((p) => p.id === packageId)) {
      setPackageId('');
    }
  }, [matchingPackages, packageId]);

  function toggleComplaint(label: string) {
    setSelectedComplaints((prev) =>
      prev.includes(label) ? prev.filter((c) => c !== label) : [...prev, label]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!customerName.trim()) return setError('Please enter your name.');
    if (customerPhone.replace(/\D/g, '').length < 10) {
      return setError('Enter a valid 10-digit WhatsApp mobile number.');
    }
    if (!effectiveBrand) return setError('Select or enter your bike brand.');
    if (!effectiveModel) return setError('Select your bike model or choose Other to type it.');

    const combined = [...selectedComplaints, complaintNote.trim()].filter(Boolean).join(', ');
    if (combined.length < 3) {
      return setError('Pick at least one complaint or type what service you need.');
    }

    const slotMeta = ARRIVAL_SLOTS.find((s) => s.label === slotLabel) ?? ARRIVAL_SLOTS[0];
    const [yy, mm, dd] = arrivalDate.split('-').map(Number);
    // Construct IST arrival timestamp (+05:30)
    const arrivalIso = new Date(
      `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}T${String(slotMeta.hour).padStart(2, '0')}:00:00+05:30`
    ).toISOString();

    setBusy(true);
    try {
      const res = await submitPublicBooking({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        make: effectiveBrand,
        model: effectiveModel,
        plateNumber: plateNumber.trim() ? plateNumber.trim().toUpperCase() : undefined,
        complaints: combined,
        packageId: packageId || null,
        expectedArrivalAt: arrivalIso,
        arrivalSlot: slotLabel,
        website: honeypot,
      });
      setConfirmed(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send booking request.');
    } finally {
      setBusy(false);
    }
  }

  const shopName = shop?.shopName ?? 'Moto Planet - Work & Service';
  const shopLocation = shop?.location ?? 'Keezh Pammam, Marthandam';
  const shopPhone = shop?.phoneWhatsapp ?? '+916382073358';
  const currency = shop?.currencySymbol ?? '₹';

  const trackUrl = confirmed
    ? `${window.location.origin}/track/${confirmed.trackingToken}`
    : '';
  const waConfirmHref = confirmed
    ? `https://wa.me/${toWhatsappDigits(shopPhone)}?text=${encodeURIComponent(
        `Hi Moto Planet, I just booked a service (${confirmed.requestCode}) for my ${effectiveBrand} ${effectiveModel}. Arrival: ${arrivalDate} (${slotLabel}).`
      )}`
    : `https://wa.me/${toWhatsappDigits(shopPhone)}`;

  return (
    <div className="ed-page">
      <header className="ed-header is-scrolled">
        <div className="ed-container ed-header-inner">
          <a
            href="/"
            className="ed-brand"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
          >
            <img src="/images/mp-logo.svg" alt="Moto Planet" className="ed-brand-logo" />
            <span className="ed-brand-name">Moto Planet</span>
          </a>

          <nav className="ed-nav" aria-label="Primary">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
            >
              Home
            </a>
            <a
              href="/#packages"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
                setTimeout(() => document.getElementById('packages')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
            >
              Packages
            </a>
            <a
              href="/#contacts"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
                setTimeout(() => document.getElementById('contacts')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
            >
              Contacts
            </a>
          </nav>

          <button type="button" className="ed-header-cta" onClick={() => onNavigate('/track')}>
            Track Bike
          </button>
        </div>
      </header>

      <main className="tk-main">
        <section className="tk-banner">
          <div className="ed-hero-watermark" aria-hidden="true">
            BOOKING
          </div>
          <div className="ed-container tk-banner-inner">
            <button type="button" className="tk-back-link" onClick={() => onNavigate('/')}>
              <ArrowLeft size={14} />
              Back to Moto Planet
            </button>
            <div className="tk-banner-row">
              <div>
                <span className="tk-kicker">
                  <MapPin size={12} />
                  {shopLocation}
                </span>
                <h1>{confirmed ? 'Booking Sent!' : 'Book a Service Slot'}</h1>
                <p>
                  {confirmed
                    ? 'Our mechanic has received your request. Track acceptance and live repair status using the link below.'
                    : 'Tell us about your bike, complaints, and when you will arrive — our mechanics will confirm before you ride in.'}
                </p>
              </div>
              {confirmed && (
                <div className="tk-banner-badges">
                  <span className="track-job-pill mono">{confirmed.requestCode}</span>
                  <span className="track-status-pill">AWAITING APPROVAL</span>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="tk-body">
          <div className="ed-container">
            {confirmed ? (
              <div className="tk-panel bk-confirm-card">
                <div className="bk-confirm-icon">
                  <CheckCircle2 size={28} />
                </div>
                <h2>We got your booking request</h2>
                <p className="tk-muted" style={{ maxWidth: 460 }}>
                  Save your Booking ID <strong className="mono">{confirmed.requestCode}</strong> or the link below. Track anytime on our <strong>Track Bike</strong> page to see the moment the shop owner accepts your slot—and once you drop off your bike, the same link turns into your live repair &amp; bill tracker.
                </p>

                <div className="bk-summary-grid">
                  <div>
                    <small>Booking ID</small>
                    <strong className="mono">{confirmed.requestCode}</strong>
                  </div>
                  <div>
                    <small>Bike</small>
                    <strong>{effectiveBrand} {effectiveModel}</strong>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <small>Arrival Slot</small>
                    <strong>{arrivalDate} · {slotLabel}</strong>
                  </div>
                </div>

                <div className="bk-link-box">
                  <span className="mono">{trackUrl}</span>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ padding: '10px 16px', flexShrink: 0 }}
                    onClick={() => {
                      navigator.clipboard?.writeText(trackUrl).then(() => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 2000);
                      }).catch(() => {});
                    }}
                  >
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    {copied ? 'Copied' : 'Copy Link'}
                  </button>
                </div>

                <div className="bk-confirm-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => onNavigate(`/track/${confirmed.trackingToken}`)}
                  >
                    <Search size={15} />
                    Open Status Tracker
                  </button>
                  <a
                    href={waConfirmHref}
                    target="_blank"
                    rel="noreferrer"
                    className="ed-contact-btn is-orange"
                  >
                    <MessageCircle size={15} />
                    Ping on WhatsApp
                  </a>
                </div>
              </div>
            ) : (
              <div className="bk-layout">
                <form className="tk-panel bk-form" onSubmit={handleSubmit}>
                  {/* Honeypot anti-spam field */}
                  <input
                    type="text"
                    name="website"
                    autoComplete="off"
                    tabIndex={-1}
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                    style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }}
                    aria-hidden="true"
                  />

                  {error && <div className="bk-error-banner" role="alert">{error}</div>}

                  <div className="bk-section">
                    <span className="ed-kicker-dark">1. Your Details</span>
                    <div className="bk-row-2">
                      <label className="bk-field">
                        <span>Your Name *</span>
                        <input
                          className="bk-input"
                          type="text"
                          placeholder="e.g., Arjun Kumar"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          required
                        />
                      </label>
                      <label className="bk-field">
                        <span>WhatsApp Number *</span>
                        <input
                          className="bk-input"
                          type="tel"
                          placeholder="10-digit mobile number"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          required
                        />
                      </label>
                    </div>
                  </div>

                  <div className="bk-section">
                    <span className="ed-kicker-dark">2. Your Bike</span>
                    <div className="bk-chips">
                      {brands.map((b) => (
                        <button
                          key={b}
                          type="button"
                          className={`bk-chip ${brand === b ? 'active' : ''}`}
                          onClick={() => setBrand(b)}
                        >
                          {b}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`bk-chip ${brand === 'OTHER' ? 'active' : ''}`}
                        onClick={() => setBrand('OTHER')}
                      >
                        Other
                      </button>
                    </div>
                    {brand === 'OTHER' && (
                      <input
                        className="bk-input"
                        type="text"
                        placeholder="Enter bike brand (e.g., Royal Enfield, Suzuki)"
                        value={customBrand}
                        onChange={(e) => setCustomBrand(e.target.value)}
                        required
                      />
                    )}
                    <div className="bk-row-2">
                      <label className="bk-field">
                        <span>Bike Model *</span>
                        {brand !== 'OTHER' && brandModels.length > 0 ? (
                          <select
                            className="bk-input bk-select"
                            value={selectedModelOption}
                            onChange={(e) => setSelectedModelOption(e.target.value)}
                            required={!usingCustomModelInput}
                          >
                            <option value="">Select {effectiveBrand} model</option>
                            {brandModels.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                            <option value="__OTHER__">Other (not in list)</option>
                          </select>
                        ) : (
                          <input
                            className="bk-input"
                            type="text"
                            placeholder="e.g., Duke 250, Classic 350"
                            value={customModel}
                            onChange={(e) => setCustomModel(e.target.value)}
                            required
                          />
                        )}
                      </label>
                      <label className="bk-field">
                        <span>Plate Number</span>
                        <input
                          className="bk-input mono"
                          type="text"
                          placeholder="TN 74 AB 1234"
                          value={plateNumber}
                          onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
                        />
                      </label>
                    </div>

                    {brand !== 'OTHER' && brandModels.length > 0 && selectedModelOption === '__OTHER__' && (
                      <label className="bk-field">
                        <span>Enter Bike Model *</span>
                        <input
                          className="bk-input"
                          type="text"
                          placeholder="Type your exact bike model"
                          value={customModel}
                          onChange={(e) => setCustomModel(e.target.value)}
                          required
                        />
                        <small className="bk-helper-note">
                          Sent directly to our mechanic — not added to our catalog automatically.
                        </small>
                      </label>
                    )}

                    {(checkingCustomer || customerCheck?.returningCustomer) && (
                      <div className={`bk-returning-note ${customerCheck?.returningCustomer ? 'is-found' : ''}`} role="status">
                        {checkingCustomer && !customerCheck?.returningCustomer ? (
                          <span>Checking workshop records...</span>
                        ) : customerCheck?.returningCustomer ? (
                          <>
                            <div className="bk-returning-copy">
                              <CheckCircle2 size={15} />
                              <span>
                                <strong>Welcome back!</strong> Existing Moto Planet record found
                                {customerCheck.matchedBy === 'BOTH'
                                  ? ' (mobile & plate match)'
                                  : customerCheck.matchedBy === 'PLATE'
                                    ? ' (plate match)'
                                    : ' (mobile match)'}
                                {customerCheck.visitCount > 0
                                  ? ` · ${customerCheck.visitCount} previous ${customerCheck.visitCount === 1 ? 'visit' : 'visits'}`
                                  : ''}
                                .
                              </span>
                            </div>
                            {customerCheck.matchedBike &&
                              effectiveModel.toLowerCase() !== customerCheck.matchedBike.model.toLowerCase() && (
                                <button
                                  type="button"
                                  className="bk-use-bike-btn"
                                  onClick={() =>
                                    applyMatchedBike(
                                      customerCheck.matchedBike!.make,
                                      customerCheck.matchedBike!.model
                                    )
                                  }
                                >
                                  Use {customerCheck.matchedBike.make} {customerCheck.matchedBike.model}
                                </button>
                              )}
                          </>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="bk-section">
                    <span className="ed-kicker-dark">3. Complaints / Work Needed</span>
                    <div className="bk-chips">
                      {QUICK_COMPLAINTS.map((c) => {
                        const active = selectedComplaints.includes(c);
                        return (
                          <button
                            key={c}
                            type="button"
                            className={`bk-chip ${active ? 'active' : ''}`}
                            onClick={() => toggleComplaint(c)}
                          >
                            {active && <Check size={13} />}
                            {c}
                          </button>
                        );
                      })}
                    </div>
                    <textarea
                      className="bk-textarea"
                      placeholder="Describe any other issues, sounds, or parts you want checked..."
                      value={complaintNote}
                      onChange={(e) => setComplaintNote(e.target.value)}
                      rows={3}
                    />
                  </div>

                  {matchingPackages.length > 0 && (
                    <div className="bk-section">
                      <span className="ed-kicker-dark">4. Service Package (Optional)</span>
                      <div className="bk-pkg-list">
                        <button
                          type="button"
                          className={`bk-pkg-option ${packageId === '' ? 'active' : ''}`}
                          onClick={() => setPackageId('')}
                        >
                          <span>No package — inspect first</span>
                        </button>
                        {matchingPackages.map((pkg) => (
                          <button
                            key={pkg.id}
                            type="button"
                            className={`bk-pkg-option ${packageId === pkg.id ? 'active' : ''}`}
                            onClick={() => setPackageId(pkg.id)}
                          >
                            <div>
                              <strong>{pkg.name}</strong>
                              <small>{pkg.brand} · {pkg.itemCount} items</small>
                            </div>
                            <span className="mono bk-pkg-price">
                              {currency}{Math.round(pkg.totalPrice).toLocaleString('en-IN')}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bk-section">
                    <span className="ed-kicker-dark">
                      {matchingPackages.length > 0 ? '5.' : '4.'} When Will You Arrive?
                    </span>
                    <div className="bk-chips">
                      <button
                        type="button"
                        className={`bk-chip ${arrivalDate === localDateInput(0) ? 'active' : ''}`}
                        onClick={() => setArrivalDate(localDateInput(0))}
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        className={`bk-chip ${arrivalDate === localDateInput(1) ? 'active' : ''}`}
                        onClick={() => setArrivalDate(localDateInput(1))}
                      >
                        Tomorrow
                      </button>
                      <label className="bk-date-inline">
                        <Calendar size={14} />
                        <input
                          type="date"
                          min={localDateInput(0)}
                          value={arrivalDate}
                          onChange={(e) => setArrivalDate(e.target.value)}
                          required
                        />
                      </label>
                    </div>
                    <div className="bk-slot-grid">
                      {ARRIVAL_SLOTS.map((slot) => (
                        <button
                          key={slot.label}
                          type="button"
                          className={`bk-slot-btn ${slotLabel === slot.label ? 'active' : ''}`}
                          onClick={() => setSlotLabel(slot.label)}
                        >
                          <Clock size={14} />
                          <span>{slot.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <button type="submit" className="bk-submit-btn" disabled={busy}>
                    {busy ? 'Sending booking...' : 'Send Booking Request'}
                  </button>
                </form>

                <aside className="tk-panel tk-help-panel">
                  <span className="ed-kicker-dark">How It Works</span>
                  <h3>Zero wait when you arrive</h3>
                  <ul className="tk-help-list">
                    <li>
                      <Check size={15} strokeWidth={2.5} />
                      <span>Send your bike details, complaints &amp; arrival slot.</span>
                    </li>
                    <li>
                      <Check size={15} strokeWidth={2.5} />
                      <span>Our mechanic reviews and accepts your booking.</span>
                    </li>
                    <li>
                      <Check size={15} strokeWidth={2.5} />
                      <span>Bring your bike in — we mark it arrived and start work.</span>
                    </li>
                    <li>
                      <Check size={15} strokeWidth={2.5} />
                      <span>Your same tracking link shows live progress &amp; final bill.</span>
                    </li>
                  </ul>
                  <a
                    href={`https://wa.me/${toWhatsappDigits(shopPhone)}?text=${encodeURIComponent('Hi Moto Planet, I want to check service availability.')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="ed-contact-btn is-orange"
                    style={{ alignSelf: 'flex-start' }}
                  >
                    <MessageCircle size={15} />
                    Call / WhatsApp Shop
                  </a>
                </aside>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="ed-footer">
        <div className="ed-container">
          <div className="ed-footer-bottom" style={{ borderTop: 'none', paddingTop: 0 }}>
            <span>© {new Date().getFullYear()} {shopName} · {shopLocation}</span>
            <div className="ed-footer-links">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/');
                }}
              >
                Home
              </a>
              <a href={apiUrl('/privacy')} target="_blank" rel="noreferrer">
                Privacy Policy
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

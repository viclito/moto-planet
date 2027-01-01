import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  apiUrl,
  extractTrackingToken,
  fetchPublicTrack,
  formatPhoneDisplay,
  toWhatsappDigits,
  type PublicTrackDto,
} from '../api';

interface TrackPageProps {
  token: string | null;
  onNavigate: (path: string) => void;
}

const PROGRESS_STAGES = [
  { key: 'RECEIVED', label: 'Received' },
  { key: 'WORKING', label: 'In Work' },
  { key: 'READY', label: 'Ready' },
  { key: 'DELIVERED', label: 'Delivered' },
] as const;

function getStageIndex(status: string): number {
  switch (status) {
    case 'RECEIVED':
    case 'PENDING':
      return 0;
    case 'DIAGNOSING':
    case 'WAITING_PARTS':
    case 'IN_PROGRESS':
      return 1;
    case 'READY':
      return 2;
    case 'DELIVERED':
    case 'COMPLETED':
      return 3;
    case 'CANCELLED':
    default:
      return -1;
  }
}

const BOOKING_STAGES = [
  { key: 'NEW', label: 'Requested' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'DROPOFF', label: 'Drop Off' },
  { key: 'WORK', label: 'In Service' },
] as const;

function getBookingStageIndex(status: string): number {
  if (status === 'NEW') return 0;
  if (status === 'ACCEPTED') return 1;
  if (status === 'ARRIVED') return 3;
  return -1;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TrackPage({ token, onNavigate }: TrackPageProps) {
  const [data, setData] = useState<PublicTrackDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lookupInput, setLookupInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);

  function loadStatus(target: string, silent = false) {
    if (!silent) {
      setData(null);
      setError(null);
    } else {
      setRefreshing(true);
    }
    fetchPublicTrack(target)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!silent) setError(err instanceof Error ? err.message : 'Tracking link not found.');
      })
      .finally(() => {
        setRefreshing(false);
      });
  }

  useEffect(() => {
    if (!token) {
      setData(null);
      setError(null);
      return;
    }
    loadStatus(token, false);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadStatus(token, true);
      }
    }, 20000);
    return () => window.clearInterval(interval);
  }, [token]);

  function handleLookup(e: FormEvent) {
    e.preventDefault();
    const cleaned = extractTrackingToken(lookupInput);
    if (cleaned.length < 4) {
      setLookupError('Enter your Booking ID (e.g. BK-1234), tracking code, or WhatsApp link.');
      return;
    }
    setLookupError(null);
    onNavigate(`/track/${cleaned}`);
  }

  const isBooking = data?.kind === 'BOOKING';
  const stageIndex = data && !isBooking ? getStageIndex(data.status) : -1;
  const bookingStageIndex = data && isBooking ? getBookingStageIndex(data.status) : -1;
  const shopName = data?.shopName ?? 'Moto Planet - Work & Service';
  const shopLocation = data?.shopLocation ?? 'Keezh Pammam, Marthandam';
  const shopPhone = data?.shopPhone ?? '+916382073358';
  const phoneHref = `tel:${shopPhone.replace(/\s+/g, '')}`;
  const waHref = `https://wa.me/${toWhatsappDigits(shopPhone)}?text=${encodeURIComponent(
    data
      ? `Hi Moto Planet, checking on my ${data.bikeLabel} (${data.jobCode}).`
      : 'Hi Moto Planet, I need help tracking my bike service.'
  )}`;

  return (
    <div className="ed-page">
      {/* Same site header (always dark solid on Track page) */}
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
              href="/#about"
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

          <button
            type="button"
            className="ed-header-cta"
            onClick={() => onNavigate(token ? '/track' : '/')}
          >
            {token ? 'Track Another' : 'Back to Site'}
          </button>
        </div>
      </header>

      <main className="tk-main">
        {/* Clean Editorial Header Banner */}
        <section className="tk-banner">
          <div className="ed-hero-watermark" aria-hidden="true">
            TRACKING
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
                <h1>{data ? data.bikeLabel : 'Track Your Bike'}</h1>
                <p>
                  {data
                    ? data.title
                    : 'Paste your private tracking code or WhatsApp link to view live workshop progress and itemized bill details.'}
                </p>
              </div>

              {data && (
                <div className="tk-banner-badges">
                  <span className="track-job-pill mono">{data.jobCode}</span>
                  <span
                    className={`track-status-pill ${
                      data.status === 'READY' || data.status === 'DELIVERED' || data.status === 'COMPLETED' || data.status === 'ACCEPTED'
                        ? 'is-ready'
                        : data.status === 'CANCELLED' || data.status === 'DECLINED'
                          ? 'is-cancelled'
                          : ''
                    }`}
                  >
                    {data.status === 'NEW' ? 'AWAITING APPROVAL' : data.status.replace(/_/g, ' ')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Main Content */}
        <section className="tk-body">
          <div className="ed-container">
            {!token ? (
              <div className="tk-lookup-grid">
                <form className="tk-panel" onSubmit={handleLookup}>
                  <span className="ed-kicker-dark">Live Status Lookup</span>
                  <h2>Enter your tracking link or code</h2>
                  <p className="tk-muted">
                    Works with your Booking ID (like <strong className="mono">BK-1234</strong>), tracking code, or the full WhatsApp link.
                  </p>

                  <div className="tk-input-row">
                    <input
                      className="pill-input"
                      type="text"
                      placeholder="BK-1234, code, or WhatsApp link"
                      value={lookupInput}
                      onChange={(e) => {
                        setLookupInput(e.target.value);
                        if (lookupError) setLookupError(null);
                      }}
                    />
                    <button type="submit" className="btn-primary tk-submit-btn">
                      <Search size={16} />
                      Check Status
                    </button>
                  </div>
                  {lookupError && <div className="tk-error">{lookupError}</div>}
                </form>

                <aside className="tk-panel tk-help-panel">
                  <span className="ed-kicker-dark">Quick Help</span>
                  <h3>What you can see here</h3>
                  <ul className="tk-help-list">
                    <li>
                      <Check size={15} strokeWidth={2.5} />
                      <span>Live stage from Received and In Work to Ready</span>
                    </li>
                    <li>
                      <Check size={15} strokeWidth={2.5} />
                      <span>Check-in time &amp; estimated delivery time</span>
                    </li>
                    <li>
                      <Check size={15} strokeWidth={2.5} />
                      <span>Clear parts, consumables &amp; labor bill summary</span>
                    </li>
                    <li>
                      <ShieldCheck size={15} strokeWidth={2.3} />
                      <span>Private link — no login required, no phone exposed</span>
                    </li>
                  </ul>
                  <a href={waHref} target="_blank" rel="noreferrer" className="ed-contact-btn is-orange" style={{ alignSelf: 'flex-start' }}>
                    <MessageCircle size={15} />
                    Ask on WhatsApp
                  </a>
                </aside>
              </div>
            ) : error ? (
              <div className="tk-panel tk-center-panel">
                <h2>Tracking link not found</h2>
                <p className="tk-muted">{error}</p>
                <div className="tk-center-actions">
                  <button type="button" className="btn-primary" onClick={() => onNavigate('/track')}>
                    <Search size={15} />
                    Try Another Code
                  </button>
                  <a href={waHref} target="_blank" rel="noreferrer" className="ed-contact-btn is-orange">
                    <MessageCircle size={15} />
                    WhatsApp Workshop
                  </a>
                </div>
              </div>
            ) : !data ? (
              <div className="tk-panel tk-center-panel">
                <p className="tk-muted" style={{ margin: 0 }}>Loading live bike status...</p>
              </div>
            ) : isBooking ? (
              <div className="tk-detail-grid">
                <div className="tk-detail-main">
                  <div className="tk-panel">
                    <div className="tk-panel-head">
                      <h2>
                        {data.status === 'ACCEPTED'
                          ? 'Booking Accepted'
                          : data.status === 'DECLINED'
                            ? 'Booking Declined'
                            : 'Booking Request Sent'}
                      </h2>
                      <span
                        className={`badge ${
                          data.status === 'ACCEPTED'
                            ? 'badge-teal'
                            : data.status === 'DECLINED'
                              ? 'badge-amber-soft'
                              : 'badge-amber-soft'
                        }`}
                      >
                        {data.status === 'NEW' ? 'Awaiting Confirmation' : data.status}
                      </span>
                    </div>

                    {bookingStageIndex >= 0 && (
                      <div className="track-stepper" style={{ marginBottom: 12 }}>
                        {BOOKING_STAGES.map((stage, idx) => {
                          const done = idx < bookingStageIndex;
                          const active = idx === bookingStageIndex;
                          return (
                            <div
                              key={stage.key}
                              className={`track-step ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}
                            >
                              <div className="track-step-dot">
                                {done ? <Check size={12} strokeWidth={3} /> : idx + 1}
                              </div>
                              <span>{stage.label}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <p className="tk-muted" style={{ marginTop: 4 }}>
                      {data.status === 'ACCEPTED'
                        ? 'Your booking is confirmed! Please ride in during your arrival slot — once your bike arrives, this same link becomes your live repair & bill tracker.'
                        : data.status === 'DECLINED'
                          ? 'Sorry, the workshop could not accept this slot right now. Reach out on WhatsApp or book a different slot.'
                          : 'Our mechanic has received your booking request and will confirm it shortly. Keep this link handy.'}
                    </p>

                    {data.staffNote && (
                      <div className="bk-note-box">
                        <strong>Workshop Note:</strong> {data.staffNote}
                      </div>
                    )}

                    <div className="tk-booking-refresh-row">
                      <span className="tk-auto-note">Auto-checks every 20 seconds</span>
                      {token && (
                        <button
                          type="button"
                          className="tk-refresh-btn"
                          disabled={refreshing}
                          onClick={() => loadStatus(token, true)}
                        >
                          <RefreshCw size={13} className={refreshing ? 'spin' : ''} />
                          {refreshing ? 'Checking...' : 'Check Again'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="tk-panel">
                    <div className="tk-panel-head">
                      <h2>Submitted Details</h2>
                    </div>
                    <div className="bk-summary-grid">
                      <div>
                        <small>Bike</small>
                        <strong>{data.bikeLabel}{data.plateNumber ? ` · ${data.plateNumber}` : ''}</strong>
                      </div>
                      <div>
                        <small>Expected Arrival</small>
                        <strong>
                          {data.expectedArrivalAt
                            ? new Date(data.expectedArrivalAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                            : '—'}
                          {data.arrivalSlot ? ` · ${data.arrivalSlot}` : ''}
                        </strong>
                      </div>
                      <div style={{ gridColumn: '1 / -1' }}>
                        <small>Complaints / Service Requested</small>
                        <strong>{data.complaints ?? data.title}</strong>
                      </div>
                      {data.packageName && (
                        <div style={{ gridColumn: '1 / -1' }}>
                          <small>Requested Package</small>
                          <strong>{data.packageName}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <aside className="tk-detail-side">
                  <div className="tk-panel tk-action-panel">
                    <h3>Need to reschedule?</h3>
                    <p className="tk-muted">Reach {shopName} directly regarding booking {data.jobCode}.</p>
                    <a className="btn-primary" style={{ textDecoration: 'none', width: '100%' }} href={phoneHref}>
                      <Phone size={16} />
                      Call {formatPhoneDisplay(shopPhone)}
                    </a>
                    <a className="ed-contact-btn is-orange" style={{ justifyContent: 'center', width: '100%', padding: '12px 16px' }} href={waHref} target="_blank" rel="noreferrer">
                      <MessageCircle size={16} />
                      Message on WhatsApp
                    </a>
                    {data.status === 'DECLINED' && (
                      <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={() => onNavigate('/book')}>
                        Book Another Slot
                      </button>
                    )}
                  </div>
                </aside>
              </div>
            ) : (
              <div className="tk-detail-grid">
                <div className="tk-detail-main">
                  {stageIndex >= 0 && (
                    <div className="tk-panel">
                      <div className="tk-panel-head">
                        <h2>Service Progress</h2>
                        {data.status === 'WAITING_PARTS' && (
                          <span className="badge badge-amber-soft">Waiting for Parts</span>
                        )}
                      </div>
                      <div className="track-stepper">
                        {PROGRESS_STAGES.map((stage, idx) => {
                          const done = idx < stageIndex || (idx === 3 && stageIndex === 3);
                          const active = idx === stageIndex && stageIndex < 3;
                          return (
                            <div key={stage.key} className={`track-step ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}>
                              <div className="track-step-dot">
                                {done ? <Check size={12} strokeWidth={3} /> : idx + 1}
                              </div>
                              <span>{stage.label}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="tk-panel">
                    <div className="tk-panel-head">
                      <h2>Service Timeline</h2>
                    </div>
                    <div className="timeline">
                      {data.timeline.map((ev, idx) => (
                        <div key={`${ev.changedAt}-${idx}`} className="timeline-row">
                          <span className="timeline-dot" />
                          <div>
                            <div style={{ fontSize: 13.5, fontWeight: 700 }}>{ev.status.replace(/_/g, ' ')}</div>
                            {ev.note && <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>{ev.note}</div>}
                            <div className="mono" style={{ fontSize: 11, color: 'var(--ink-soft)', marginTop: 3 }}>
                              {formatDateTime(ev.changedAt)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <aside className="tk-detail-side">
                  <div className="tk-panel">
                    <div className="tk-time-stack">
                      <div className="job-foot-cell">
                        <div className="job-foot-icon"><Calendar size={14} /></div>
                        <div>
                          <div className="job-foot-lbl">Checked In</div>
                          <div className="job-foot-val">{formatDateTime(data.receivedAt)}</div>
                        </div>
                      </div>
                      <div className="job-foot-cell">
                        <div className="job-foot-icon"><Clock size={14} /></div>
                        <div>
                          <div className="job-foot-lbl">{data.deliveredAt ? 'Delivered' : 'Est. Ready'}</div>
                          <div className="job-foot-val">{formatDateTime(data.deliveredAt ?? data.promisedAt)}</div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {data.estimatedCost != null && Number(data.estimatedCost) > 0 && data.status !== 'DELIVERED' && data.status !== 'COMPLETED' && (
                    <div className="tk-panel" style={{ borderColor: 'rgba(232, 93, 4, 0.28)', background: '#fff7f2' }}>
                      <div className="tk-panel-head">
                        <h2>Estimated Cost</h2>
                        <span className="badge badge-teal">Approx</span>
                      </div>
                      <div className="mono" style={{ fontSize: 26, fontWeight: 800, color: 'var(--orange-burnt)', lineHeight: 1.1 }}>
                        {data.currencySymbol}{Number(data.estimatedCost).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </div>
                      <p className="tk-muted" style={{ fontSize: 12 }}>
                        Approximate estimate shared at check-in. Final amount may adjust if extra parts are confirmed.
                      </p>
                    </div>
                  )}

                  {data.items.length > 0 && (
                    <div className="tk-panel">
                      <div className="tk-panel-head">
                        <h2>Bill Summary</h2>
                        <span className={`badge ${data.paymentStatus === 'PAID' ? 'badge-teal' : 'badge-amber-soft'}`}>
                          {data.paymentStatus}
                        </span>
                      </div>
                      <div className="tk-bill-list">
                        {data.items.map((item, idx) => (
                          <div key={idx} className="tk-bill-row">
                            <span>{item.label} {item.quantity > 1 ? `×${item.quantity}` : ''}</span>
                            <span className="mono">{data.currencySymbol}{Number(item.lineTotal).toFixed(0)}</span>
                          </div>
                        ))}
                        {Number(data.discountAmount ?? 0) > 0 && (
                          <div className="tk-bill-row is-muted">
                            <span>Discount</span>
                            <span className="mono" style={{ color: '#166534' }}>
                              -{data.currencySymbol}{Number(data.discountAmount).toFixed(0)}
                            </span>
                          </div>
                        )}
                        {Number(data.gstAmount) > 0 && (
                          <div className="tk-bill-row is-muted">
                            <span>GST</span>
                            <span className="mono">{data.currencySymbol}{Number(data.gstAmount).toFixed(0)}</span>
                          </div>
                        )}
                      </div>
                      <div className="tk-bill-total">
                        <span>Total</span>
                        <span className="mono">{data.currencySymbol}{Number(data.totalAmount).toFixed(0)}</span>
                      </div>
                    </div>
                  )}

                  <div className="tk-panel tk-action-panel">
                    <h3>Need an update?</h3>
                    <p className="tk-muted">Reach {shopName} directly regarding job {data.jobCode}.</p>
                    <a className="btn-primary" style={{ textDecoration: 'none', width: '100%' }} href={phoneHref}>
                      <Phone size={16} />
                      Call {formatPhoneDisplay(shopPhone)}
                    </a>
                    <a className="ed-contact-btn is-orange" style={{ justifyContent: 'center', width: '100%', padding: '12px 16px' }} href={waHref} target="_blank" rel="noreferrer">
                      <MessageCircle size={16} />
                      Message on WhatsApp
                    </a>
                  </div>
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
              <a href={apiUrl('/delete-account')} target="_blank" rel="noreferrer">
                Delete Account
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

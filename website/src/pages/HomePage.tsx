import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Search,
  Wrench,
} from 'lucide-react';
import {
  apiUrl,
  extractTrackingToken,
  fetchPublicShop,
  formatPhoneDisplay,
  toWhatsappDigits,
  type PublicShopDto,
} from '../api';
import { BIKE_IMAGE_LIBRARY, resolvePackageBikeImage } from '../bikeImages';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

const DEFAULT_SHOP: PublicShopDto = {
  shopName: 'Moto Planet - Work & Service',
  shopNameTamil: 'மோட்டோ பிளானட்',
  proprietorName: 'J. Vigin',
  location: 'Keezh Pammam, Marthandam',
  phoneWhatsapp: '+916382073358',
  currencySymbol: '₹',
  countryCode: '+91',
  brands: ['KTM', 'Bajaj', 'Honda', 'TVS', 'Hero', 'Yamaha'],
  modelCount: 13,
  mechanicCount: 4,
  packages: [
    {
      id: 'default-general',
      name: 'General Service (Standard)',
      brand: 'UNIVERSAL',
      description: 'Engine oil, chain lube, spark plug check & full service labor',
      totalPrice: 1160,
      itemCount: 3,
      items: [
        { label: 'Rowe Motor Oil 20W40 (1L)', itemType: 'PART', quantity: 1 },
        { label: 'Chain Lube & Clean', itemType: 'PART', quantity: 1 },
        { label: 'General Service Labor', itemType: 'LABOR', quantity: 1 },
      ],
    },
  ],
};

const HIGHLIGHTS = [
  { title: 'Engine Oil & Filter', note: 'Motul, Rowe & genuine oil grades matched to your bike.' },
  { title: 'Brakes & Disc Pads', note: 'Pad replacement, caliper cleaning, and fluid bleeding.' },
  { title: 'Chain & Drivetrain', note: 'Slack tuning, sprocket checks, clean & lube every visit.' },
  { title: 'Full Safety Check', note: 'Lights, battery, clutch play, cables & tyre pressure.' },
];

const FAQS = [
  {
    q: 'How do I track my bike while it is in the workshop?',
    a: 'When you drop off your motorcycle, we send a private tracking link directly to your WhatsApp. Tap it anytime—no login or app download required—to see live job progress, expected ready time, and your itemized bill.',
  },
  {
    q: 'Which motorcycle and scooter brands do you service?',
    a: 'We handle multi-brand two-wheelers including KTM, Bajaj, Honda, TVS, Hero, and Yamaha—from routine oil changes and periodic servicing to major engine repairs and accident rebuilds.',
  },
  {
    q: 'Will I see exact part prices and labor charges separately?',
    a: 'Yes. Every spare part, consumable, and labor charge is listed line by line on your digital job summary so there are no surprise totals at delivery.',
  },
  {
    q: 'Do you use genuine oil brands like Motul and Rowe?',
    a: 'Yes. We stock quality consumables including Motul and Rowe engine oils, oil filters, brake pads, and chain maintenance kits suited to each motorcycle model.',
  },
  {
    q: 'How can I pay for my bike service?',
    a: 'We accept UPI, Cash, and Card payments directly at the workshop counter upon delivery.',
  },
];

export function HomePage({ onNavigate }: HomePageProps) {
  const [shop, setShop] = useState<PublicShopDto>(DEFAULT_SHOP);
  const [activePkgIndex, setActivePkgIndex] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [scrolled, setScrolled] = useState(false);

  const [trackInput, setTrackInput] = useState('');
  const [trackError, setTrackError] = useState<string | null>(null);

  const [bottomTrackInput, setBottomTrackInput] = useState('');
  const [bottomTrackError, setBottomTrackError] = useState<string | null>(null);
  const [mapReloadKey, setMapReloadKey] = useState(0);
  const mapFrameRef = useRef<HTMLDivElement | null>(null);
  const lastMapWidthRef = useRef(0);

  useEffect(() => {
    const el = mapFrameRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new ResizeObserver((entries) => {
      const width = Math.round(entries[0]?.contentRect.width ?? 0);
      if (width <= 0) return;
      if (lastMapWidthRef.current === 0) {
        lastMapWidthRef.current = width;
        return;
      }
      if (Math.abs(width - lastMapWidthRef.current) > 40) {
        lastMapWidthRef.current = width;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => setMapReloadKey((k) => k + 1), 250);
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = (isInitial: boolean) => {
      fetchPublicShop()
        .then((data) => {
          if (!active) return;
          setShop(data);
          if (isInitial) setActivePkgIndex(0);
        })
        .catch(() => {
          if (!active) return;
          // Strictly hide live workshop counter if the backend is unreachable or errors.
          setShop((prev) => ({ ...prev, liveStatus: null }));
        });
    };
    load(true);
    const interval = window.setInterval(() => load(false), 60000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  function handleTrackSubmit(e: FormEvent) {
    e.preventDefault();
    const token = extractTrackingToken(trackInput);
    if (token.length < 6) {
      setTrackError('Enter your tracking code or paste the full WhatsApp link.');
      return;
    }
    setTrackError(null);
    onNavigate(`/track/${token}`);
  }

  function handleBottomTrackSubmit(e: FormEvent) {
    e.preventDefault();
    const token = extractTrackingToken(bottomTrackInput);
    if (token.length < 6) {
      setBottomTrackError('Enter your tracking code or paste the full WhatsApp link.');
      return;
    }
    setBottomTrackError(null);
    onNavigate(`/track/${token}`);
  }

  const rawLive = shop.liveStatus;
  const liveStatus =
    rawLive &&
    typeof rawLive.bikesInShop === 'number' &&
    Number.isFinite(rawLive.bikesInShop) &&
    rawLive.bikesInShop >= 0 &&
    (rawLive.status === 'AVAILABLE' || rawLive.status === 'BUSY' || rawLive.status === 'FULL')
      ? rawLive
      : null;

  const liveCopy =
    liveStatus?.status === 'AVAILABLE'
      ? { cls: 'is-open', title: 'Open for Walk-In', note: 'You can bring your bike in now for service.' }
      : liveStatus?.status === 'BUSY'
        ? { cls: 'is-busy', title: 'Moderately Busy', note: 'Walk-ins welcome — call ahead for same-day delivery.' }
        : { cls: 'is-full', title: 'High Workshop Load', note: 'Please call or WhatsApp before visiting today.' };

  const packages = shop.packages.length > 0 ? shop.packages : DEFAULT_SHOP.packages;
  const activePkg = packages[Math.min(activePkgIndex, packages.length - 1)];
  const activePkgImage = resolvePackageBikeImage(activePkg);
  const phoneHref = `tel:${shop.phoneWhatsapp.replace(/\s+/g, '')}`;
  const waHref = `https://wa.me/${toWhatsappDigits(shop.phoneWhatsapp)}?text=${encodeURIComponent(
    `Hi ${shop.shopName}, I would like to enquire about a bike service.`
  )}`;

  return (
    <div className="ed-page">
      {/* Top Navigation */}
      <header className={`ed-header ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="ed-container ed-header-inner">
          <a
            href="#top"
            className="ed-brand"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <img src="/images/mp-logo.svg" alt="Moto Planet" className="ed-brand-logo" />
            <span className="ed-brand-name">Moto Planet</span>
          </a>

          <nav className="ed-nav" aria-label="Primary">
            <a href="#about">About Us</a>
            <a href="#packages">Packages</a>
            <a href="#advantages">Advantages</a>
            <a href="#brands">Brands</a>
            <a href="#faq">FAQ</a>
            <a href="#contacts">Contacts</a>
          </nav>

          <div className="ed-header-actions">
            <button type="button" className="ed-header-cta-ghost" onClick={() => onNavigate('/book')}>
              Book Service
            </button>
            <button type="button" className="ed-header-cta" onClick={() => onNavigate('/track')}>
              Track Bike
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Band + Overlapping Bike */}
        <section className="ed-hero">
          <div className="ed-hero-backdrop" aria-hidden="true" />
          <div className="ed-hero-watermark" aria-hidden="true">
            MOTO PLANET
          </div>

          <div className="ed-container ed-hero-content">
            <span className="ed-hero-eyebrow">
              <MapPin size={12} />
              {shop.location} · {shop.shopNameTamil}
            </span>
            <h1>
              Precision two-wheeler service &amp; live tracking in Marthandam
            </h1>

            <div className="ed-hero-bike-stage">
              <img
                src="/images/bike-duke.jpg"
                alt="Orange trellis-frame naked streetfighter motorcycle"
                className="ed-hero-bike-img"
              />
            </div>
          </div>
        </section>

        {/* Crisp White Overlap Intro */}
        <section className="ed-hero-intro">
          <div className="ed-container">
            <p>
              From quick oil changes to major engine rebuilds, Moto Planet keeps every bike logged,
              priced transparently, and trackable live on WhatsApp. Run by {shop.proprietorName}.
            </p>

            {!liveStatus && (
              <div className="ed-intro-book-row">
                <button type="button" className="ed-intro-book-btn" onClick={() => onNavigate('/book')}>
                  Book a Service Slot
                </button>
              </div>
            )}

            {/* Live Workshop Load — strictly hidden whenever backend status is unavailable */}
            {liveStatus && (
              <div className={`ed-live-card ${liveCopy.cls}`} role="status" aria-live="polite">
                <div className="ed-live-left">
                  <span className="ed-live-dot" aria-hidden="true" />
                  <div className="ed-live-text">
                    <strong>{liveCopy.title}</strong>
                    <small>{liveCopy.note}</small>
                  </div>
                </div>

                <div className="ed-live-right">
                  <div className="ed-live-count">
                    <span>{liveStatus.bikesInShop}</span>
                    <small>
                      {liveStatus.bikesInShop === 1 ? 'bike in shop' : 'bikes in shop'}
                      {liveStatus.readyForPickup > 0 ? ` · ${liveStatus.readyForPickup} ready` : ''}
                    </small>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="ed-live-cta is-solid" onClick={() => onNavigate('/book')}>
                      Book Slot
                    </button>
                    <a href={waHref} target="_blank" rel="noreferrer" className="ed-live-cta">
                      <MessageCircle size={14} />
                      {liveStatus.status === 'FULL' ? 'Check Slot' : 'Ask Shop'}
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Bold Orange Inline Track Strip */}
        <section id="track-strip" className="ed-orange-strip">
          <div className="ed-container">
            <form className="ed-strip-form" onSubmit={handleTrackSubmit}>
              <div className="ed-strip-label">
                <strong>Track Your Bike</strong>
              </div>

              <div className="ed-strip-field">
                <div className="ed-track-pill-box">
                  <Search size={17} />
                  <input
                    id="hero-track-input"
                    type="text"
                    placeholder="Paste code or WhatsApp link"
                    aria-label="Paste tracking code or WhatsApp link"
                    value={trackInput}
                    onChange={(e) => {
                      setTrackInput(e.target.value);
                      if (trackError) setTrackError(null);
                    }}
                  />
                  <button type="submit" className="ed-track-pill-btn">
                    Track
                  </button>
                </div>
                {trackError && <small className="ed-strip-error">{trackError}</small>}
              </div>
            </form>
          </div>
        </section>

        {/* About Us: Clean Photo + Text Below */}
        <section id="about" className="ed-about">
          <div className="ed-about-media">
            <img
              src="/images/about-workshop.jpg"
              alt="Mechanic servicing a motorcycle rear wheel at the bay"
              className="ed-about-photo"
            />
          </div>
          <div className="ed-about-content">
            <div className="ed-container ed-about-inner">
              <span className="ed-book-kicker">About Moto Planet</span>
              <h2>About Us</h2>
              <p>
                Located at {shop.location}, {shop.shopName} is a dedicated multi-brand two-wheeler
                workshop built for honest mechanical work and clear communication. With{' '}
                {shop.mechanicCount} workshop technicians and parts reference for {shop.modelCount}+
                models, every repair comes with an itemized bill and real-time WhatsApp tracking from
                check-in to delivery.
              </p>
              <div className="ed-about-actions">
                <a href={waHref} target="_blank" rel="noreferrer" className="ed-outline-btn">
                  <MessageCircle size={15} />
                  WhatsApp Workshop
                </a>
                <a href={phoneHref} className="ed-outline-btn">
                  <Phone size={15} />
                  {formatPhoneDisplay(shop.phoneWhatsapp)}
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Split Showcase Band (Live Service Packages) */}
        <section id="packages" className="ed-showcase">
          <div className="ed-showcase-split">
            <div className="ed-showcase-white">
              <div className="ed-showcase-left-inner">
                <span className="ed-kicker-dark">Service Packages</span>
                <h2>{activePkg.name}</h2>
                {activePkg.description && (
                  <p className="ed-showcase-desc">{activePkg.description}</p>
                )}

                <ul className="ed-showcase-list">
                  {activePkg.items.map((item, idx) => (
                    <li key={`${activePkg.id}-${idx}`}>
                      <Check size={14} strokeWidth={2.6} />
                      <span>
                        {item.label}
                        {item.quantity > 1 ? ` ×${item.quantity}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>

                {packages.length > 1 && (
                  <div className="ed-pkg-switcher" role="tablist" aria-label="Choose package">
                    {packages.map((pkg, idx) => (
                      <button
                        key={pkg.id}
                        type="button"
                        role="tab"
                        aria-selected={idx === activePkgIndex}
                        className={`ed-pkg-tab ${idx === activePkgIndex ? 'is-active' : ''}`}
                        onClick={() => setActivePkgIndex(idx)}
                      >
                        {pkg.brand === 'UNIVERSAL' ? 'Standard' : pkg.brand}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="ed-showcase-orange">
              <div className="ed-showcase-watermark" aria-hidden="true">
                SERVICE
              </div>
              <div className="ed-showcase-price-block">
                <span className="ed-showcase-brand">{activePkg.brand}</span>
                <strong className="mono">
                  {shop.currencySymbol}
                  {Math.round(Number(activePkg.totalPrice))}
                </strong>
                <small>Indicative package total · parts &amp; labor</small>
              </div>
              <img
                src={activePkgImage.src}
                alt={activePkgImage.alt}
                className="ed-showcase-bike"
              />
            </div>
          </div>

          <div className="ed-container">
            <div className="ed-highlights-row">
              {HIGHLIGHTS.map((item, idx) => (
                <div key={item.title} className="ed-highlight-item">
                  <span className="ed-highlight-num mono">0{idx + 1}</span>
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.note}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Overlapping Alternating Editorial Advantages */}
        <section id="advantages" className="ed-advantages">
          <div className="ed-container">
            <div className="ed-adv-head">
              <h2>Our Advantages</h2>
              <span className="ed-adv-ghost" aria-hidden="true">
                WORKSHOP
              </span>
            </div>
          </div>

          <div className="ed-adv-row">
            <div className="ed-adv-media">
              <img src="/images/adv-engine.jpg" alt="Clean motorcycle engine and brake hardware" />
            </div>
            <div className="ed-adv-ribbon ed-ribbon-orange">
              <span className="ed-ribbon-ghost" aria-hidden="true">
                PRICING
              </span>
              <h3>Transparent Parts Pricing</h3>
              <p>
                Every engine oil, filter, brake pad, and labor line is priced upfront and itemized
                clearly. No hidden shop fees or surprise totals at pickup.
              </p>
            </div>
          </div>

          <div className="ed-adv-row is-reverse">
            <div className="ed-adv-ribbon ed-ribbon-carbon">
              <span className="ed-ribbon-ghost" aria-hidden="true">
                TRACKING
              </span>
              <h3>Live WhatsApp Tracking</h3>
              <p>
                Receive your private tracking link right at check-in. Follow every step from
                Received and In Work to Ready for Pickup straight from your phone.
              </p>
            </div>
            <div className="ed-adv-media is-studio">
              <img src="/images/bike-r15.jpg" alt="Blue fully faired supersport motorcycle" />
            </div>
          </div>

          <div className="ed-adv-row">
            <div className="ed-adv-media is-studio">
              <img src="/images/bike-dominar.jpg" alt="Emerald green 400cc sport-tourer motorcycle" />
            </div>
            <div className="ed-adv-ribbon ed-ribbon-orange">
              <span className="ed-ribbon-ghost" aria-hidden="true">
                EXPERTISE
              </span>
              <h3>Multi-Brand Care</h3>
              <p>
                Dedicated service support for KTM, Bajaj, Honda, TVS, Hero, Yamaha and everyday
                commuter scooters—from oil changes to complete rebuilds.
              </p>
            </div>
          </div>

          <div className="ed-adv-row is-reverse">
            <div className="ed-adv-ribbon ed-ribbon-carbon">
              <span className="ed-ribbon-ghost" aria-hidden="true">
                SERVICE
              </span>
              <h3>Direct Mechanic Access</h3>
              <p>
                Speak directly with {shop.proprietorName} and our floor technicians about issues,
                part choices, and realistic delivery times—no call-center runaround.
              </p>
            </div>
            <div className="ed-adv-media is-studio">
              <img src="/images/bike-apache.jpg" alt="Titanium grey track sport motorcycle" />
            </div>
          </div>
        </section>

        {/* Full-Width Brands & Bike Lineup Strip */}
        <section id="brands" className="ed-brands-band">
          <div className="ed-container">
            <div className="ed-brands-head">
              <h2>Brands &amp; Bikes We Service</h2>
              <p>Parts reference maintained across {shop.modelCount}+ motorcycle models — from commuters to 400cc tourers</p>
            </div>

            <div className="ed-bike-gallery">
              {BIKE_IMAGE_LIBRARY.map((bike) => (
                <div key={bike.key} className="ed-bike-card">
                  <div className="ed-bike-card-img">
                    <img src={bike.src} alt={bike.alt} loading="lazy" />
                  </div>
                  <strong>{bike.label}</strong>
                  <small>{bike.segment}</small>
                </div>
              ))}
            </div>

            <div className="ed-brands-grid">
              {shop.brands.map((brand) => (
                <div key={brand} className="ed-brand-tile">
                  <span>{brand}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Split Track Your Bike Band */}
        <section className="ed-book-band">
          <div className="ed-book-photo">
            <img src="/images/adv-rider.jpg" alt="Motorcycle ready for the road" />
          </div>
          <div className="ed-book-panel">
            <div className="ed-book-inner">
              <h2>Track Your Bike</h2>
              <p>Paste the code or link from your WhatsApp message.</p>

              <form onSubmit={handleBottomTrackSubmit} className="ed-book-form">
                <div className="ed-track-pill-box is-lg">
                  <Search size={18} />
                  <input
                    type="text"
                    placeholder="Paste code or WhatsApp link"
                    aria-label="Paste tracking code or WhatsApp link"
                    value={bottomTrackInput}
                    onChange={(e) => {
                      setBottomTrackInput(e.target.value);
                      if (bottomTrackError) setBottomTrackError(null);
                    }}
                  />
                </div>
                {bottomTrackError && <small className="ed-strip-error">{bottomTrackError}</small>}
                <button type="submit" className="ed-track-solid-btn">
                  Track Status
                </button>
              </form>
            </div>
          </div>
        </section>

        {/* Minimal Hairline Accordion FAQ */}
        <section id="faq" className="ed-faq">
          <div className="ed-faq-ghost" aria-hidden="true">
            QUESTIONS
          </div>
          <div className="ed-container ed-faq-inner">
            <h2>Questions &amp; Answers</h2>

            <div className="ed-faq-list">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className={`ed-faq-item ${isOpen ? 'is-open' : ''}`}>
                    <button
                      type="button"
                      className="ed-faq-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                    >
                      <span>{item.q}</span>
                      {isOpen ? <Minus size={18} /> : <Plus size={18} />}
                    </button>
                    {isOpen && <p className="ed-faq-answer">{item.a}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Contacts & Map Band */}
        <section id="contacts" className="ed-contacts-section">
          <div className="ed-container">
            <div className="ed-contacts-head">
              <div>
                <span className="ed-kicker-dark">Visit Us</span>
                <h2>Find Moto Planet in Marthandam</h2>
              </div>
              <a
                href="https://www.google.com/maps/search/?api=1&query=Keezh+Pammam+Marthandam+Tamil+Nadu"
                target="_blank"
                rel="noreferrer"
                className="ed-map-link"
              >
                <MapPin size={15} />
                Open in Google Maps
              </a>
            </div>

            <div className="ed-contacts-grid">
              <div className="ed-contacts-card">
                <div className="ed-contacts-brand">Moto Planet</div>
                <p className="ed-contacts-tagline">
                  Multi-brand two-wheeler service &amp; repairs with transparent billing and live WhatsApp tracking.
                </p>

                <div className="ed-contact-list">
                  <div className="ed-contact-row">
                    <span className="ed-contact-icon"><MapPin size={16} /></span>
                    <div>
                      <small>Workshop Address</small>
                      <strong>{shop.location}</strong>
                      <span>Kanyakumari District, Tamil Nadu, India</span>
                    </div>
                  </div>

                  <div className="ed-contact-row">
                    <span className="ed-contact-icon"><Wrench size={16} /></span>
                    <div>
                      <small>Proprietor</small>
                      <strong>{shop.proprietorName}</strong>
                    </div>
                  </div>

                  <div className="ed-contact-row">
                    <span className="ed-contact-icon"><Phone size={16} /></span>
                    <div>
                      <small>Phone &amp; WhatsApp</small>
                      <a href={phoneHref}>{formatPhoneDisplay(shop.phoneWhatsapp)}</a>
                    </div>
                  </div>
                </div>

                <div className="ed-contact-actions">
                  <a href={phoneHref} className="ed-contact-btn is-orange">
                    <Phone size={15} />
                    Call Workshop
                  </a>
                  <a href={waHref} target="_blank" rel="noreferrer" className="ed-contact-btn is-light">
                    <MessageCircle size={15} />
                    WhatsApp Us
                  </a>
                </div>
              </div>

              <div className="ed-contacts-map-frame" ref={mapFrameRef}>
                <iframe
                  key={mapReloadKey}
                  title="Moto Planet location in Keezh Pammam, Marthandam"
                  src="https://www.google.com/maps?q=Keezh+Pammam,+Marthandam,+Tamil+Nadu&z=15&output=embed"
                  width="100%"
                  height="100%"
                  frameBorder={0}
                  style={{ border: 0, display: 'block', width: '100%', height: '100%' }}
                  allowFullScreen
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="ed-footer">
        <div className="ed-container">
          <div className="ed-footer-top">
            <div className="ed-footer-brand">
              <div className="ed-brand">
                <img src="/images/mp-logo.svg" alt="Moto Planet" className="ed-brand-logo" />
                <span className="ed-brand-name">Moto Planet</span>
              </div>
              <p>
                Work &amp; Service · {shop.location}. Honest bike care with live tracking sent directly to your WhatsApp.
              </p>
            </div>

            <div className="ed-footer-col">
              <h4>Explore</h4>
              <a href="#about">About Us</a>
              <a href="#packages">Service Packages</a>
              <a href="#advantages">Our Advantages</a>
              <a href="#brands">Brands We Service</a>
              <a href="#faq">FAQ</a>
            </div>

            <div className="ed-footer-col">
              <h4>Customers</h4>
              <a
                href="/track"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/track');
                }}
              >
                Track Your Bike
              </a>
              <a href={waHref} target="_blank" rel="noreferrer">
                WhatsApp Workshop
              </a>
              <a href={phoneHref}>{formatPhoneDisplay(shop.phoneWhatsapp)}</a>
            </div>

            <div className="ed-footer-col">
              <h4>Workshop</h4>
              <span>{shop.location}</span>
              <span>Tamil Nadu, India</span>
              <span>Prop. {shop.proprietorName}</span>
            </div>
          </div>

          <div className="ed-footer-bottom">
            <span>© {new Date().getFullYear()} {shop.shopName}. All rights reserved.</span>
            <div className="ed-footer-links">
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

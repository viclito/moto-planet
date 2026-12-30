import type { PublicShopDto } from './api';

export interface BikeImageEntry {
  key: string;
  label: string;
  segment: string;
  src: string;
  alt: string;
  keywords: string[];
}

export const BIKE_IMAGE_LIBRARY: BikeImageEntry[] = [
  {
    key: 'duke',
    label: 'Duke 200 / 250 / 390',
    segment: 'Streetfighter',
    src: '/images/bike-duke.jpg',
    alt: 'KTM Duke style orange trellis-frame streetfighter motorcycle',
    keywords: ['duke', 'ktm', 'rc 200', 'rc200', 'rc 390', 'rc390', 'adventure 390', 'adv 390'],
  },
  {
    key: 'r15',
    label: 'R15 / Faired Sport',
    segment: 'Supersport',
    src: '/images/bike-r15.jpg',
    alt: 'Yamaha R15 style racing-blue supersport motorcycle',
    keywords: ['r15', 'r3', 'supersport', 'faired'],
  },
  {
    key: 'dominar',
    label: 'Dominar 250 / 400',
    segment: 'Power Tourer',
    src: '/images/bike-dominar.jpg',
    alt: 'Bajaj Dominar 400 style emerald-green sport-tourer motorcycle',
    keywords: ['dominar', '400', 'tourer', 'd400', 'd250'],
  },
  {
    key: 'pulsar',
    label: 'Pulsar / NS / N Series',
    segment: 'Naked 150–250cc',
    src: '/images/bike-pulsar.jpg',
    alt: 'Bajaj Pulsar NS200 style matte-grey naked sport motorcycle',
    keywords: ['pulsar', 'ns200', 'ns 200', 'ns160', 'n160', 'n250', 'rs200', '220f', 'bajaj'],
  },
  {
    key: 'cbr',
    label: 'CBR 250R / 650R',
    segment: 'Sport Tourer',
    src: '/images/bike-cbr.jpg',
    alt: 'Honda CBR style crimson-red sport-touring motorcycle',
    keywords: ['cbr', 'cb300', 'cb 300', 'hornet', 'honda'],
  },
  {
    key: 'apache',
    label: 'Apache RTR / RR 310',
    segment: 'Track Sport',
    src: '/images/bike-apache.jpg',
    alt: 'TVS Apache RR 310 style titanium-grey track sport motorcycle',
    keywords: ['apache', 'rr310', 'rr 310', 'rtr', 'tvs', '310'],
  },
  {
    key: 'fz',
    label: 'FZ / MT / Commuter',
    segment: 'Street Naked',
    src: '/images/hero-bike.jpg',
    alt: 'FZ style matte-charcoal naked street motorcycle',
    keywords: ['fz', 'fzs', 'mt-15', 'mt15', 'yamaha', 'universal', 'standard'],
  },
];

const FALLBACK_IMAGE = {
  src: '/images/hero-bike.jpg',
  alt: 'Moto Planet serviced street motorcycle',
};

export function resolvePackageBikeImage(
  pkg: Pick<PublicShopDto['packages'][number], 'name' | 'brand' | 'description'>
): { src: string; alt: string } {
  const haystack = `${pkg.brand} ${pkg.name} ${pkg.description ?? ''}`.toLowerCase();

  // Check more specific model names first (e.g. R15 before Yamaha, Dominar before Bajaj)
  const match = BIKE_IMAGE_LIBRARY.find((entry) =>
    entry.keywords.some((kw) => haystack.includes(kw))
  );
  if (match) {
    return { src: match.src, alt: `${pkg.name} — ${match.alt}` };
  }

  return FALLBACK_IMAGE;
}

/**
 * Default taxonomy: item categories and campus places.
 *
 * Idempotent by design — safe to run on every boot or seed. Slugs are the
 * stable contract between the database, the seed data and the client filters,
 * so they must never be renamed once shipped.
 */

import { query } from './pool.js';
import { logger } from '../lib/logger.js';

export interface CategorySeed {
  slug: string;
  label: string;
  icon: string;
  sortOrder: number;
}

export const DEFAULT_CATEGORIES: CategorySeed[] = [
  { slug: 'electronics', label: 'Electronics', icon: 'Headphones', sortOrder: 10 },
  { slug: 'keys', label: 'Keys', icon: 'KeyRound', sortOrder: 20 },
  { slug: 'wallets-cards', label: 'Wallets & Cards', icon: 'Wallet', sortOrder: 30 },
  { slug: 'bags-luggage', label: 'Bags & Luggage', icon: 'Backpack', sortOrder: 40 },
  { slug: 'documents-id', label: 'Documents & ID', icon: 'IdCard', sortOrder: 50 },
  { slug: 'clothing', label: 'Clothing', icon: 'Shirt', sortOrder: 60 },
  { slug: 'eyewear', label: 'Eyewear', icon: 'Glasses', sortOrder: 70 },
  { slug: 'water-bottles', label: 'Water Bottles', icon: 'Milk', sortOrder: 80 },
  { slug: 'sports-gear', label: 'Sports Gear', icon: 'Dumbbell', sortOrder: 90 },
  { slug: 'musical-instruments', label: 'Musical Instruments', icon: 'Music', sortOrder: 100 },
  { slug: 'pets', label: 'Pets', icon: 'PawPrint', sortOrder: 110 },
  { slug: 'medication', label: 'Medication', icon: 'Pill', sortOrder: 120 },
  { slug: 'umbrellas', label: 'Umbrellas', icon: 'Umbrella', sortOrder: 130 },
  { slug: 'books-notebooks', label: 'Books & Notebooks', icon: 'BookOpen', sortOrder: 140 },
  { slug: 'jewelry', label: 'Jewellery', icon: 'Gem', sortOrder: 150 },
  { slug: 'other', label: 'Other', icon: 'Package', sortOrder: 900 },
];

export interface PlaceSeed {
  slug: string;
  name: string;
  kind: 'campus' | 'building' | 'transit' | 'city' | 'landmark';
  latitude: number | null;
  longitude: number | null;
}

/**
 * Sample campus coordinates. These are clearly-labelled demonstration
 * locations for the development seed, not a claim about a real institution.
 * The campus sits around 12.9716 N / 77.5946 E.
 */
export const DEFAULT_PLACES: PlaceSeed[] = [
  { slug: 'northfield-campus', name: 'Northfield Campus', kind: 'campus', latitude: 12.9716, longitude: 77.5946 },
  { slug: 'central-library', name: 'Central Library', kind: 'building', latitude: 12.9734, longitude: 77.5962 },
  { slug: 'computing-lab', name: 'Computing Lab', kind: 'building', latitude: 12.9722, longitude: 77.5931 },
  { slug: 'campus-canteen', name: 'Campus Canteen', kind: 'building', latitude: 12.9704, longitude: 77.5951 },
  { slug: 'north-bus-stand', name: 'North Bus Stand', kind: 'transit', latitude: 12.9751, longitude: 77.5938 },
  { slug: 'campus-gym', name: 'Campus Gym', kind: 'building', latitude: 12.9692, longitude: 77.5974 },
  { slug: 'auditorium', name: 'Main Auditorium', kind: 'building', latitude: 12.9741, longitude: 77.5918 },
  { slug: 'admin-block', name: 'Admin Block', kind: 'building', latitude: 12.9709, longitude: 77.5926 },
  { slug: 'parking-lot', name: 'East Parking Lot', kind: 'landmark', latitude: 12.9685, longitude: 77.5991 },
  { slug: 'lecture-hall-b', name: 'Lecture Hall B', kind: 'building', latitude: 12.9729, longitude: 77.5944 },
  { slug: 'seminar-room-2', name: 'Seminar Room 2', kind: 'building', latitude: 12.9716, longitude: 77.5909 },
  { slug: 'hostel-block-a', name: 'Hostel Block A', kind: 'building', latitude: 12.9674, longitude: 77.5935 },
];

/**
 * Insert any missing categories/places. Never overwrites an existing row so
 * that operator edits made through the admin console survive a re-seed.
 */
export async function seedTaxonomy(): Promise<{ categories: number; places: number }> {
  let categories = 0;
  let places = 0;

  for (const c of DEFAULT_CATEGORIES) {
    const res = await query(
      `INSERT INTO categories (slug, label, icon, sort_order)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id`,
      [c.slug, c.label, c.icon, c.sortOrder],
    );
    categories += res.length;
  }

  for (const p of DEFAULT_PLACES) {
    const res = await query(
      `INSERT INTO places (slug, name, kind, latitude, longitude)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id`,
      [p.slug, p.name, p.kind, p.latitude, p.longitude],
    );
    places += res.length;
  }

  if (categories || places) {
    logger.info('taxonomy seeded', { categories, places });
  }
  return { categories, places };
}

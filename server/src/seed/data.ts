import type { Condition } from '../models/Auction.js';

/** Rupees -> paise. */
const r = (rupees: number) => rupees * 100;

export const DEMO_PASSWORD = 'Demo@12345';

export interface SeedAccount {
  key: string;
  role: 'admin' | 'seller' | 'buyer' | 'bidder';
  label: string;
  name: string;
  email: string;
  password: string;
  city: string;
  bio?: string;
}

/** Shown on the login page ONLY when DEMO_MODE=true. */
export const DEMO_ACCOUNTS: SeedAccount[] = [
  { key: 'admin', role: 'admin', label: 'Admin', name: 'Asha Menon', email: 'admin@demo.test', password: DEMO_PASSWORD, city: 'Kochi' },
  {
    key: 'seller',
    role: 'seller',
    label: 'Seller',
    name: 'Meera Kapoor',
    email: 'seller@demo.test',
    password: DEMO_PASSWORD,
    city: 'Mumbai',
    bio: 'Restorer of mid-century furniture and collector of mechanical watches. Every piece is inspected and photographed in my Bandra studio.',
  },
  { key: 'buyer', role: 'buyer', label: 'Buyer', name: 'Arjun Rao', email: 'buyer@demo.test', password: DEMO_PASSWORD, city: 'Bengaluru' },
];

export const EXTRA_BIDDERS: SeedAccount[] = [
  {
    key: 'seller2',
    role: 'seller',
    label: 'Seller',
    name: 'Dev Malhotra',
    email: 'dev@demo.test',
    password: DEMO_PASSWORD,
    city: 'Jaipur',
    bio: 'Second-generation jeweller. Hallmarked pieces only, shipped insured.',
  },
  { key: 'priya', role: 'bidder', label: 'Bidder', name: 'Priya Nair', email: 'priya@demo.test', password: DEMO_PASSWORD, city: 'Chennai' },
  { key: 'rohan', role: 'bidder', label: 'Bidder', name: 'Rohan Gupta', email: 'rohan@demo.test', password: DEMO_PASSWORD, city: 'Delhi' },
  { key: 'kabir', role: 'bidder', label: 'Bidder', name: 'Kabir Singh', email: 'kabir@demo.test', password: DEMO_PASSWORD, city: 'Chandigarh' },
  { key: 'ananya', role: 'bidder', label: 'Bidder', name: 'Ananya Iyer', email: 'ananya@demo.test', password: DEMO_PASSWORD, city: 'Pune' },
  { key: 'vikram', role: 'bidder', label: 'Bidder', name: 'Vikram Desai', email: 'vikram@demo.test', password: DEMO_PASSWORD, city: 'Ahmedabad' },
  { key: 'sneha', role: 'bidder', label: 'Bidder', name: 'Sneha Banerjee', email: 'sneha@demo.test', password: DEMO_PASSWORD, city: 'Kolkata' },
  { key: 'ishaan', role: 'bidder', label: 'Bidder', name: 'Ishaan Verma', email: 'ishaan@demo.test', password: DEMO_PASSWORD, city: 'Lucknow' },
];

export const CATEGORIES = [
  { name: 'Watches', slug: 'watches', icon: 'watch', image: 'chronograph-1.jpg', description: 'Mechanical, quartz and vintage timepieces.' },
  { name: 'Jewellery', slug: 'jewellery', icon: 'gem', image: 'pearls-1.jpg', description: 'Hallmarked gold, diamonds and pearls.' },
  { name: 'Fine Art', slug: 'art', icon: 'palette', image: 'still-life-1.jpg', description: 'Original paintings and works on paper.' },
  { name: 'Furniture & Decor', slug: 'furniture', icon: 'armchair', image: 'sofa-1.jpg', description: 'Mid-century, restored and designer pieces.' },
  { name: 'Cameras & Tech', slug: 'cameras', icon: 'camera', image: 'mirrorless-1.jpg', description: 'Cameras, lenses and audio equipment.' },
  { name: 'Fashion', slug: 'fashion', icon: 'shirt', image: 'red-bag-1.jpg', description: 'Bags, footwear and accessories.' },
  { name: 'Music & Vinyl', slug: 'music', icon: 'music', image: 'vinyl-1.jpg', description: 'Instruments and record collections.' },
  { name: 'Cycles & Motors', slug: 'vehicles', icon: 'bike', image: 'road-bike-1.jpg', description: 'Bicycles, motorcycles and cars.' },
];

export type SeedPlan =
  | { kind: 'live'; startedMinAgo: number; endsInMin: number; bids: number; leader?: string; buyerAutoBidMax?: number; buyerWatches?: boolean; buyerBids?: boolean }
  | { kind: 'scheduled'; startsInMin: number; durationMin: number }
  | { kind: 'draft'; startsInMin: number; durationMin: number }
  | { kind: 'closed'; endedMinAgo: number; durationMin: number; bids: number; leader?: string; paid: boolean }
  | { kind: 'cancelled'; endedMinAgo: number; durationMin: number };

export interface SeedAuction {
  title: string;
  description: string;
  category: string;
  condition: Condition;
  images: string[];
  seller: 'seller' | 'seller2';
  startingPrice: number;
  minIncrement: number;
  reservePrice?: number;
  plan: SeedPlan;
}

const H = 60;
const D = 24 * 60;

export const AUCTIONS: SeedAuction[] = [
  // ---------- LIVE ----------
  {
    title: 'Vintage steel automatic wristwatch, 34 mm',
    description:
      'Self-winding three-hand wristwatch in brushed and polished stainless steel with a slate-grey dial, engine-turned bezel and sapphire crystal. Serviced in 2025 with paperwork; keeps +3 s/day. Bracelet fits a 17.5 cm wrist with two spare links included. Light desk-diving marks on the clasp only.',
    category: 'watches',
    condition: 'excellent',
    images: ['chronograph-1.jpg', 'chronograph-2.jpg'],
    seller: 'seller',
    startingPrice: r(42000),
    minIncrement: r(1000),
    reservePrice: r(60000),
    plan: { kind: 'live', startedMinAgo: 3 * D, endsInMin: 4, bids: 14, buyerWatches: true, buyerBids: true },
  },
  {
    title: 'Emerald velvet three-seat sofa',
    description:
      'Deep emerald cotton-velvet sofa on tapered solid-oak legs. Kiln-dried hardwood frame, pocket-sprung seat and feather-wrapped cushions. 214 cm wide, 88 cm deep. From a smoke-free, pet-free home; professionally cleaned last month. Pickup from Bandra or insured delivery within Mumbai.',
    category: 'furniture',
    condition: 'like_new',
    images: ['sofa-1.jpg', 'sofa-2.jpg'],
    seller: 'seller',
    startingPrice: r(38000),
    minIncrement: r(1000),
    plan: { kind: 'live', startedMinAgo: 2 * D, endsInMin: 47, bids: 9, leader: 'buyer', buyerAutoBidMax: r(72000) },
  },
  {
    title: 'Floral still life, oil on canvas, after the Dutch masters',
    description:
      'A faithful study in the manner of 17th-century Dutch flower painting: tulips, peonies and poppies against a near-black ground. Oil on linen canvas, 60 × 75 cm, signed lower right and dated 2019. Unframed; varnished and ready to hang. Certificate of authenticity from the artist.',
    category: 'art',
    condition: 'excellent',
    images: ['still-life-1.jpg', 'still-life-2.jpg'],
    seller: 'seller',
    startingPrice: r(85000),
    minIncrement: r(2500),
    reservePrice: r(140000),
    plan: { kind: 'live', startedMinAgo: 4 * D, endsInMin: 3 * H, bids: 11 },
  },
  {
    title: 'Hand-welted brown leather Oxfords, UK 9',
    description:
      'Goodyear-welted cap-toe Oxfords in burnished chestnut calf, made by a Kanpur workshop. Worn twice indoors. Leather soles are unscuffed; comes with cedar shoe trees and two flannel dust bags.',
    category: 'fashion',
    condition: 'like_new',
    images: ['oxfords-1.jpg'],
    seller: 'seller2',
    startingPrice: r(6500),
    minIncrement: r(250),
    plan: { kind: 'live', startedMinAgo: 1 * D, endsInMin: 25, bids: 7, buyerBids: true },
  },
  {
    title: 'Full-frame mirrorless camera with three lenses',
    description:
      '24 MP full-frame mirrorless body (18,400 shutter count) with 28–70 mm zoom, 50 mm f/1.8 prime and an adapted 85 mm portrait lens. Two batteries, charger, 128 GB card and a padded sling bag. Sensor cleaned; no dust spots at f/16.',
    category: 'cameras',
    condition: 'excellent',
    images: ['mirrorless-1.jpg', 'mirrorless-2.jpg', 'dslr-1.jpg'],
    seller: 'seller',
    startingPrice: r(95000),
    minIncrement: r(2000),
    plan: { kind: 'live', startedMinAgo: 2 * D, endsInMin: 6 * H, bids: 8 },
  },
  {
    title: 'Akoya pearl strand with 18k white-gold clasp',
    description:
      'Single strand of 7–7.5 mm Akoya pearls with bright lustre and minimal blemishes, hand-knotted on silk. 45 cm princess length with an 18k white-gold filigree clasp. Restrung in 2024. Includes original presentation box.',
    category: 'jewellery',
    condition: 'excellent',
    images: ['pearls-1.jpg', 'pearls-2.jpg'],
    seller: 'seller2',
    startingPrice: r(48000),
    minIncrement: r(1000),
    plan: { kind: 'live', startedMinAgo: 3 * D, endsInMin: 12, bids: 12, buyerBids: true, buyerWatches: true },
  },
  {
    title: 'Steel-frame road bicycle with brown leather saddle',
    description:
      'Lugged chromoly frame (56 cm) rebuilt with a 2×9 drivetrain, new cables and fresh bar tape. 700×28c tyres with fewer than 300 km. Rides quietly and shifts cleanly. Pedals not included.',
    category: 'vehicles',
    condition: 'good',
    images: ['road-bike-1.jpg', 'road-bike-2.jpg'],
    seller: 'seller',
    startingPrice: r(18000),
    minIncrement: r(500),
    plan: { kind: 'live', startedMinAgo: 1 * D, endsInMin: 1 * D + 2 * H, bids: 5 },
  },
  {
    title: '"Monsoon Fire" — abstract acrylic on canvas',
    description:
      'Large abstract in saturated cadmium reds, ochre and teal built up with palette knife. 90 × 120 cm on a 4 cm gallery-wrapped stretcher, painted edges. Signed on the reverse. Ships rolled or stretched.',
    category: 'art',
    condition: 'new',
    images: ['monsoon-1.jpg'],
    seller: 'seller',
    startingPrice: r(22000),
    minIncrement: r(1000),
    plan: { kind: 'live', startedMinAgo: 1 * D, endsInMin: 2 * D, bids: 4 },
  },
  {
    title: 'Pair of white-oak bar stools',
    description:
      'Two counter-height stools (66 cm seat) in white-washed oak with mortise-and-tenon joinery and a hard-wax finish. Light wear on the footrests consistent with use.',
    category: 'furniture',
    condition: 'good',
    images: ['stools-1.jpg'],
    seller: 'seller',
    startingPrice: r(4000),
    minIncrement: r(200),
    plan: { kind: 'live', startedMinAgo: 6 * H, endsInMin: 3 * D, bids: 2 },
  },
  {
    title: 'Solid-top acoustic dreadnought guitar',
    description:
      'Solid Sitka spruce top with mahogany back and sides. Low action, straight neck, new phosphor-bronze strings. Plays in tune up the neck. Hard case and humidifier included.',
    category: 'music',
    condition: 'excellent',
    images: ['guitar-1.jpg'],
    seller: 'seller',
    startingPrice: r(28000),
    minIncrement: r(500),
    plan: { kind: 'live', startedMinAgo: 1 * D, endsInMin: 14 * H, bids: 6, buyerWatches: true },
  },
  {
    title: 'Wireless noise-cancelling over-ear headphones',
    description:
      'Closed-back wireless headphones with adaptive noise cancelling and 30-hour battery. Ear pads replaced in November. Boxed with carry case, USB-C cable and aux lead.',
    category: 'cameras',
    condition: 'like_new',
    images: ['headphones-1.jpg'],
    seller: 'seller2',
    startingPrice: r(9000),
    minIncrement: r(250),
    plan: { kind: 'live', startedMinAgo: 1 * D, endsInMin: 4 * H, bids: 10 },
  },
  {
    title: 'Trio of spun-brass pendant lamps',
    description:
      'Three hand-spun brass dome pendants with an aged satin finish and fabric-braided cords (2 m each). E27 holders, wired to IS standards. Bulbs not included.',
    category: 'furniture',
    condition: 'new',
    images: ['pendant-trio-1.jpg'],
    seller: 'seller',
    startingPrice: r(12000),
    minIncrement: r(500),
    plan: { kind: 'live', startedMinAgo: 3 * H, endsInMin: 1 * D + 8 * H, bids: 0 },
  },
  {
    title: 'Round metal-frame sunglasses, green lenses',
    description:
      'Lightweight rose-gold metal frames with polarised bottle-green glass lenses. 49 mm lens width. Minor hairline on the left temple tip; lenses are perfect. With hard case.',
    category: 'fashion',
    condition: 'good',
    images: ['sunglasses-1.jpg'],
    seller: 'seller2',
    startingPrice: r(3500),
    minIncrement: r(100),
    plan: { kind: 'live', startedMinAgo: 1 * D, endsInMin: 5 * H, bids: 3 },
  },
  {
    title: 'Halo diamond ring, 18k rose gold',
    description:
      '0.9 ct round brilliant centre (G colour, VS2, IGI certified) framed by a pavé halo with a split pavé shank. 4.1 g of 18k rose gold, ring size 13, resizable once at no charge. Shipped insured with certificate.',
    category: 'jewellery',
    condition: 'new',
    images: ['diamond-ring-1.jpg', 'diamond-ring-2.jpg'],
    seller: 'seller2',
    startingPrice: r(185000),
    minIncrement: r(5000),
    reservePrice: r(250000),
    plan: { kind: 'live', startedMinAgo: 2 * D, endsInMin: 2 * D + 4 * H, bids: 6 },
  },
  {
    title: 'Instant film camera, boxed with two packs',
    description:
      'Modern instant camera with autofocus two-element lens and built-in flash. Fires perfectly; includes two unopened packs of colour film (16 exposures) and the original box.',
    category: 'cameras',
    condition: 'like_new',
    images: ['instant-camera-1.jpg'],
    seller: 'seller',
    startingPrice: r(7500),
    minIncrement: r(250),
    plan: { kind: 'live', startedMinAgo: 1 * D, endsInMin: 38, bids: 8, leader: 'buyer' },
  },
  {
    title: 'Collection of 120 jazz and rock LPs',
    description:
      'A lifetime collection: 120 LPs including first Indian pressings from HMV and Polydor, 1960s–80s jazz, classic rock and Bollywood soundtracks. Most VG+ with inner sleeves. Full inventory spreadsheet available.',
    category: 'music',
    condition: 'good',
    images: ['vinyl-1.jpg'],
    seller: 'seller',
    startingPrice: r(35000),
    minIncrement: r(1000),
    plan: { kind: 'live', startedMinAgo: 2 * D, endsInMin: 20 * H, bids: 5 },
  },

  // ---------- SCHEDULED ----------
  {
    title: 'Restored upright piano, walnut case',
    description:
      'Fully restored upright with new hammers, bass strings and regulated action. Walnut veneer refinished in satin. Tuned to A440. Delivery within Mumbai and Pune can be arranged at cost.',
    category: 'music',
    condition: 'excellent',
    images: ['piano-1.jpg'],
    seller: 'seller',
    startingPrice: r(120000),
    minIncrement: r(2500),
    plan: { kind: 'scheduled', startsInMin: 3 * H, durationMin: 3 * D },
  },
  {
    title: 'Electric motorcycle, 2,100 km, single owner',
    description:
      'Performance electric motorcycle with fast-charge support, 2,100 km on the odometer and full service history. Always garaged. Includes home charger and both keys. Registration transferable in Rajasthan.',
    category: 'vehicles',
    condition: 'like_new',
    images: ['e-motorcycle-1.jpg', 'e-motorcycle-2.jpg'],
    seller: 'seller2',
    startingPrice: r(650000),
    minIncrement: r(10000),
    reservePrice: r(800000),
    plan: { kind: 'scheduled', startsInMin: 1 * D, durationMin: 5 * D },
  },
  {
    title: '22k gold curb-link bracelet, 24 g',
    description:
      'Hallmarked 22k (916) gold curb-link bracelet weighing 24.1 g, 19 cm with a box clasp and safety catch. Hand-finished in Jaipur. Weight certificate included.',
    category: 'jewellery',
    condition: 'new',
    images: ['gold-bracelet-1.jpg'],
    seller: 'seller2',
    startingPrice: r(65000),
    minIncrement: r(1000),
    plan: { kind: 'scheduled', startsInMin: 6 * H, durationMin: 2 * D },
  },
  {
    title: 'Mid-century mustard lounge chair',
    description:
      'Reupholstered mustard wool lounge chair with a teak frame and new webbing. Comfortable reading chair with a generous seat. 72 cm wide.',
    category: 'furniture',
    condition: 'excellent',
    images: ['lounge-chair-1.jpg'],
    seller: 'seller',
    startingPrice: r(26000),
    minIncrement: r(500),
    plan: { kind: 'scheduled', startsInMin: 2 * D, durationMin: 4 * D },
  },

  // ---------- CLOSED ----------
  {
    title: 'Minimalist black-dial wristwatch',
    description: 'Quartz wristwatch with a matte black dial, yellow seconds hand and black mesh strap. 40 mm case, 5 ATM. Boxed with spare strap.',
    category: 'watches',
    condition: 'excellent',
    images: ['black-dial-1.jpg'],
    seller: 'seller',
    startingPrice: r(15000),
    minIncrement: r(500),
    plan: { kind: 'closed', endedMinAgo: 3 * D, durationMin: 3 * D, bids: 9, leader: 'buyer', paid: true },
  },
  {
    title: 'Tufted ivory slipper chair',
    description: 'Button-tufted slipper chair in ivory boucle on white-lacquered legs. Ideal for a dressing room.',
    category: 'furniture',
    condition: 'like_new',
    images: ['ivory-armchair-1.jpg'],
    seller: 'seller',
    startingPrice: r(21000),
    minIncrement: r(500),
    plan: { kind: 'closed', endedMinAgo: 6 * D, durationMin: 4 * D, bids: 7, paid: true },
  },
  {
    title: 'Onyx pendant on 18k gold rope chain',
    description: 'Cabochon onyx pendant in a bezel setting on an 18k yellow-gold rope chain (50 cm).',
    category: 'jewellery',
    condition: 'excellent',
    images: ['gold-pendant-1.jpg'],
    seller: 'seller',
    startingPrice: r(32000),
    minIncrement: r(1000),
    plan: { kind: 'closed', endedMinAgo: 9 * D, durationMin: 5 * D, bids: 8, paid: true },
  },
  {
    title: 'Leather-strap dress watch, white dial',
    description: 'Slim dress watch with a white dial, baton indices and a tan calf strap. Fresh battery.',
    category: 'watches',
    condition: 'good',
    images: ['dress-watch-1.jpg'],
    seller: 'seller',
    startingPrice: r(8000),
    minIncrement: r(250),
    plan: { kind: 'closed', endedMinAgo: 12 * D, durationMin: 3 * D, bids: 6, paid: true },
  },
  {
    title: 'Red patent top-handle bag',
    description: 'Structured top-handle bag in lacquer-red patent leather with a silver turn-lock and detachable shoulder strap. Dust bag included.',
    category: 'fashion',
    condition: 'like_new',
    images: ['red-bag-1.jpg'],
    seller: 'seller',
    startingPrice: r(14000),
    minIncrement: r(500),
    plan: { kind: 'closed', endedMinAgo: 40, durationMin: 2 * D, bids: 8, leader: 'buyer', paid: false },
  },
  {
    title: 'Wicker and leather basket bag',
    description: 'Hand-woven wicker body with tan leather flap and handle. Lined in cotton twill.',
    category: 'fashion',
    condition: 'excellent',
    images: ['basket-bag-1.jpg'],
    seller: 'seller2',
    startingPrice: r(5500),
    minIncrement: r(250),
    plan: { kind: 'closed', endedMinAgo: 1 * D, durationMin: 3 * D, bids: 5, paid: false },
  },
  {
    title: 'Grey upholstered dining chairs, set of four',
    description: 'Four upholstered dining chairs in dove-grey woven fabric on solid ash legs (one pictured).',
    category: 'furniture',
    condition: 'good',
    images: ['dining-chair-1.jpg'],
    seller: 'seller',
    startingPrice: r(18000),
    minIncrement: r(500),
    plan: { kind: 'closed', endedMinAgo: 2 * D, durationMin: 3 * D, bids: 0, paid: false },
  },
  {
    title: 'Black V8 fastback coupe, 2019',
    description: '5.0-litre V8 fastback with a six-speed manual, 31,000 km, full dealer service history and two keys. Ceramic coated. Reserve reflects recent comparable sales.',
    category: 'vehicles',
    condition: 'excellent',
    images: ['v8-coupe-1.jpg'],
    seller: 'seller2',
    startingPrice: r(1800000),
    minIncrement: r(25000),
    reservePrice: r(2500000),
    plan: { kind: 'closed', endedMinAgo: 4 * D, durationMin: 5 * D, bids: 4, paid: false },
  },

  // ---------- DRAFT / CANCELLED ----------
  {
    title: 'Teal enamel pendant lamp',
    description: 'Factory-style enamel pendant in white with a teal ceiling rose and 1.5 m cord. Draft: photos of the wiring still to come.',
    category: 'furniture',
    condition: 'new',
    images: ['teal-lamp-1.jpg'],
    seller: 'seller',
    startingPrice: r(3000),
    minIncrement: r(100),
    plan: { kind: 'draft', startsInMin: 3 * D, durationMin: 3 * D },
  },
  {
    title: 'Copper-rim wall clock',
    description: 'Silent-sweep wall clock with a copper rim and pale wood dial, 30 cm.',
    category: 'furniture',
    condition: 'new',
    images: ['wall-clock-1.jpg'],
    seller: 'seller',
    startingPrice: r(2500),
    minIncrement: r(100),
    plan: { kind: 'cancelled', endedMinAgo: 5 * D, durationMin: 2 * D },
  },
];

/** Ratings left by the (paying) winners of sold auctions, keyed by title. */
export const RATINGS: Record<string, { score: number; comment: string }> = {
  'Minimalist black-dial wristwatch': { score: 5, comment: 'Exactly as described and shipped the next morning. Lovely packaging.' },
  'Tufted ivory slipper chair': { score: 4, comment: 'Beautiful chair. Delivery took a day longer than promised but Meera kept me updated.' },
  'Onyx pendant on 18k gold rope chain': { score: 5, comment: 'Weight matched the certificate to the decimal. Would buy again.' },
};

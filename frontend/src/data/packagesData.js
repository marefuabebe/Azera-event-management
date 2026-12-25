/**
 * Azera - Curated Packages Data Specification
 * Strictly the 4 SRS-defined Core Packages:
 * 1. Royal Habesha Wedding Package (Wedding)
 * 2. Joyous Celebration Birthday Package (Birthday)
 * 3. Honorary Shimglina Ceremony Package (Shimglina)
 * 4. Dignified Funeral Support Package (Funeral Support)
 *
 * Transparent baseline pricing in ETB, guest capacities, duration, inclusions, exclusions, and items.
 * Connects to real service definitions in eventCategoriesData.js.
 * Packages are 100% optional (Path A), customizable with identifiable deltas or booked a-la-carte (Path B).
 */

export const PACKAGES = [
  {
    id: 'pkg-wedding',
    name: 'Royal Habesha Wedding Package',
    title: 'Royal Habesha Wedding Package',
    eventType: 'WEDDING',
    categoryKey: 'WEDDING',
    popular: true,
    badgeText: 'MOST POPULAR',
    image: 'https://images.unsplash.com/photo-1583939003579-730e3918a45a?auto=format&fit=crop&w=1200&q=85',
    description: 'Comprehensive luxury wedding management, opulent botanical floral stage dais, authentic Habesha & international banquet, and master 4K cinematography.',
    priceNumeric: 185000,
    price: 185000,
    startingPrice: '185,000 ETB',
    currency: 'ETB',
    durationHours: 12,
    durationText: '12 Hours (Full Day)',
    guestCapacityMin: 150,
    guestCapacityMax: 400,
    capacityText: '150 – 400 Guests',
    inclusions: [
      'Full Wedding Planning & Coordination (Dedicated Senior Director)',
      'Luxury Botanical Floral Arch, Couple Stage Dais & Table Styling',
      'Authentic Habesha Grand Banquet Buffet (Doro Wat, Siga Wat, Kitfo, Tej)',
      'Fine-Art Wedding Photography with Premium Italian Lay-Flat Photobook',
      'Dual 4K Cinematography Cameras & Licensed Aerial Drone Highlights',
      'Acoustic Clarity Sound System, Wireless Mics & Intelligent Stage Lighting'
    ],
    exclusions: [
      'Ballroom venue hall hire fee (client arranges directly or Azera reserves on request)',
      'Alcoholic champagne beyond allocated traditional Tej and mocktail bar',
      'Out-of-city guest lodging and hotel accommodations'
    ],
    items: [
      { serviceId: 'wed-planning', serviceName: 'Wedding Planning & Day-of Coordination', defaultIncluded: true },
      { serviceId: 'wed-decoration', serviceName: 'Wedding Decoration & Stage Styling', defaultIncluded: true },
      { serviceId: 'wed-catering', serviceName: 'Wedding Catering & Banquet Food', defaultIncluded: true },
      { serviceId: 'wed-photo', serviceName: 'Wedding Photography & Lay-Flat Album', defaultIncluded: true },
      { serviceId: 'wed-video', serviceName: 'Wedding Videography & 4K Cinema Film', defaultIncluded: true },
      { serviceId: 'wed-sound', serviceName: 'Sound System & Music Equipment', defaultIncluded: true }
    ],
    availableAddons: [
      { serviceId: 'wed-tent-seating', serviceName: 'Tents, Chairs & Banquet Tables', estimatedPrice: 55000 },
      { serviceId: 'wed-transportation', serviceName: 'Bridal Car & Guest Transportation', estimatedPrice: 40000 },
      { serviceId: 'wed-venue', serviceName: 'Venue Booking & Space Arrangement', estimatedPrice: 50000 },
      { serviceId: 'wed-attire', serviceName: 'Wedding Dress & Habesha Kemis Rental', estimatedPrice: 32000 }
    ],
    customizationOptions: [
      'Remove catering if venue provides in-house food (credit applied)',
      'Upgrade to LED video wall backdrop for couple stage',
      'Add luxury bridal motorcade with Mercedes S-Class convoys',
      'Scale guest catering count above standard tier with per-cover rate'
    ]
  },
  {
    id: 'pkg-birthday',
    name: 'Joyous Celebration Birthday Package',
    title: 'Joyous Celebration Birthday Package',
    eventType: 'BIRTHDAY',
    categoryKey: 'BIRTHDAY',
    popular: false,
    image: 'https://images.unsplash.com/photo-1530103862676-de8c9debad1d?auto=format&fit=crop&w=1200&q=85',
    description: 'Turnkey celebration with bespoke thematic backdrop styling, organic balloon arches, custom multi-tier designer cake, gourmet catering, and live sound.',
    priceNumeric: 65000,
    price: 65000,
    startingPrice: '65,000 ETB',
    currency: 'ETB',
    durationHours: 6,
    durationText: '6 Hours',
    guestCapacityMin: 30,
    guestCapacityMax: 150,
    capacityText: '30 – 150 Guests',
    inclusions: [
      'Birthday Planning & Run-of-Show Timeline Management',
      'Thematic Backdrop Décor, Neon Lettering & Stage Centerpiece',
      'Multi-Tier Custom Designer Birthday Cake & Finger-Food Buffet',
      'High-Definition Candid Photography & Social Media Reel',
      'Organic Pastel & Chrome Balloon Garland Installations',
      'Sound System with DJ Console, Microphones & Party Lights'
    ],
    exclusions: [
      'Private villa or lounge rental fees',
      'Custom imported party favors beyond standard treat bags'
    ],
    items: [
      { serviceId: 'bday-planning', serviceName: 'Birthday Party Planning & Coordination', defaultIncluded: true },
      { serviceId: 'bday-decoration', serviceName: 'Birthday Thematic Decoration', defaultIncluded: true },
      { serviceId: 'bday-catering', serviceName: 'Birthday Cake & Party Catering', defaultIncluded: true },
      { serviceId: 'bday-photo-video', serviceName: 'Party Photography & Video Recap', defaultIncluded: true },
      { serviceId: 'bday-balloon', serviceName: 'Balloon Arches & Garlands', defaultIncluded: true },
      { serviceId: 'bday-sound', serviceName: 'Party Sound System & Music Setup', defaultIncluded: true }
    ],
    availableAddons: [
      { serviceId: 'bday-tent-seating', serviceName: 'Party Canopy Tents & Seating', estimatedPrice: 28000 }
    ],
    customizationOptions: [
      'Substitute cake flavors and tiers to match custom dietary needs',
      'Add live magician, face painter, or specialized interactive entertainers',
      'Extend photography and videography into full cinematic after-movie'
    ]
  },
  {
    id: 'pkg-shimglina',
    name: 'Honorary Shimglina Ceremony Package',
    title: 'Honorary Shimglina Ceremony Package',
    eventType: 'SHIMGLINA',
    categoryKey: 'SHIMGLINA',
    popular: false,
    image: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1200&q=85',
    description: 'Respectful cultural stewardship for traditional Ethiopian engagement & elder negotiations, featuring heritage Mesob decor, honorary feast, and acoustic music.',
    priceNumeric: 95000,
    price: 95000,
    startingPrice: '95,000 ETB',
    currency: 'ETB',
    durationHours: 8,
    durationText: '8 Hours',
    guestCapacityMin: 40,
    guestCapacityMax: 120,
    capacityText: '40 – 120 Guests',
    inclusions: [
      'Shimglina Traditional Protocol Planning & Elder Flow Coordination',
      'Heritage Cultural Décor with Hand-Woven Mesob Centerpieces & Tapestries',
      'Honorary Traditional Feast (Special Kitfo, Doro Wat, Bunna Ceremony & Tej)',
      'Live Traditional Acoustic Masinqo, Kirar & Kebero Performance',
      'Discreet High-Definition Photography & Video Documentation',
      'Chauffeur Van Convoy Shuttle for Esteemed Family Elders'
    ],
    exclusions: [
      'Bridal dowry or family gift purchase expenses',
      'Extended overnight hotel rooms for traveling delegations'
    ],
    items: [
      { serviceId: 'shimg-planning', serviceName: 'Shimglina Protocol & Ceremony Planning', defaultIncluded: true },
      { serviceId: 'shimg-decoration', serviceName: 'Traditional Ethiopian Cultural Decor', defaultIncluded: true },
      { serviceId: 'shimg-catering', serviceName: 'Traditional Feast & Bunna Ceremony', defaultIncluded: true },
      { serviceId: 'shimg-music', serviceName: 'Live Traditional Acoustic Music', defaultIncluded: true },
      { serviceId: 'shimg-photo-video', serviceName: 'Respectful Ceremony Photography & Video', defaultIncluded: true },
      { serviceId: 'shimg-transportation', serviceName: 'Elder & Delegate Transportation Shuttles', defaultIncluded: true }
    ],
    availableAddons: [
      { serviceId: 'shimg-venue', serviceName: 'Cultural Salon or Garden Venue Booking', estimatedPrice: 35000 }
    ],
    customizationOptions: [
      'Scale catering volume for larger family gatherings',
      'Add dedicated coffee roast ceremony stations (Bunna Tetu)',
      'Arrange VIP executive motorcade for elder delegations'
    ]
  },
  {
    id: 'pkg-funeral',
    name: 'Dignified Funeral Support Package',
    title: 'Dignified Funeral Support Package',
    eventType: 'FUNERAL_SUPPORT',
    categoryKey: 'FUNERAL_SUPPORT',
    popular: false,
    image: 'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?auto=format&fit=crop&w=1200&q=85',
    description: 'Immediate, deeply compassionate logistical relief for families during times of mourning. Rapid-setup marquee tents, dignified seating, warm refreshments, and PA sound.',
    priceNumeric: 48000,
    price: 48000,
    startingPrice: '48,000 ETB',
    currency: 'ETB',
    durationHours: 24,
    durationText: 'Multi-Day Mourning Logistics',
    guestCapacityMin: 50,
    guestCapacityMax: 300,
    capacityText: '50 – 300 Guests',
    inclusions: [
      'Dedicated Funeral Logistics Coordinator (24/7 Rapid Response)',
      'All-Weather Heavy-Duty Mourning Marquee Tent Setup & Teardown',
      'Comfortable Seating Arrangement (200 Chairs with Elder Armrests)',
      'Continuous Tea, Coffee (Bunna) & Mineral Water Hospitality Station',
      'Subtle Public Address (PA) Sound System with Wireless Microphones',
      'Logistical Transportation Support for Immediate Family & Condolences'
    ],
    exclusions: [
      'Cemetery plot or municipal burial administrative fees',
      'Religious clergy or church administration donations'
    ],
    items: [
      { serviceId: 'fun-coordination', serviceName: 'Funeral Logistics & Schedule Coordination', defaultIncluded: true },
      { serviceId: 'fun-tent', serviceName: 'Heavy-Duty Mourning Tent Arrangement', defaultIncluded: true },
      { serviceId: 'fun-chair', serviceName: 'Mourner Seating & Table Arrangement', defaultIncluded: true },
      { serviceId: 'fun-catering', serviceName: 'Comfort Food, Coffee & Tea Service', defaultIncluded: true },
      { serviceId: 'fun-sound', serviceName: 'Memorial Public Address (PA) Sound System', defaultIncluded: true },
      { serviceId: 'fun-transportation', serviceName: 'Hearse Escort & Family Transportation', defaultIncluded: true }
    ],
    availableAddons: [
      { serviceId: 'fun-photo', serviceName: 'Memorial Photography (Upon Family Request)', estimatedPrice: 16000 }
    ],
    customizationOptions: [
      'Extend tent and seating capacity for larger community mourning',
      'Add daily catered hot lunches for visiting family and mourners',
      'Provide private shuttle buses between home, service, and cemetery'
    ]
  }
];

export const getPackageById = (id) => {
  return PACKAGES.find((pkg) => pkg.id === id);
};

export const getPackagesByEventType = (eventType) => {
  if (!eventType || eventType === 'ALL') return PACKAGES;
  return PACKAGES.filter((pkg) => pkg.eventType === eventType || pkg.categoryKey === eventType);
};

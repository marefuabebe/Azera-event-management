import {
  Heart,
  Cake,
  Users,
  Bird,
  UtensilsCrossed,
  Flower2,
  Camera,
  Headphones,
  Tent,
  GraduationCap,
  House,
  Music2,
  Sparkles
} from 'lucide-react';

export const SERVICE_CATEGORIES = [
  { id: 'ALL', label: 'All Events', icon: Sparkles },
  { id: 'WEDDING', label: 'Wedding', icon: Heart, serviceName: 'Wedding' },
  { id: 'BIRTHDAY', label: 'Birthday', icon: Cake, serviceName: 'Birthday' },
  { id: 'SHIMGLINA', label: 'Shimglina', icon: Users, serviceName: 'Shimglina' },
  { id: 'FUNERAL_SUPPORT', label: 'Funeral', icon: Bird, serviceName: 'Funeral' },
  { id: 'CATERING', label: 'Catering', icon: UtensilsCrossed, serviceName: 'Catering' },
  { id: 'DECORATION', label: 'Decoration', icon: Flower2, serviceName: 'Decoration' },
  { id: 'PHOTOGRAPHY', label: 'Photography', icon: Camera, serviceName: 'Photography' },
  { id: 'SOUND_ENTERTAINMENT', label: 'Sound & Entertainment', icon: Headphones, serviceName: 'Sound & Entertainment' },
  { id: 'TENTS_SEATING', label: 'Tent & Seating', icon: Tent, serviceName: 'Tent & Seating' },
  { id: 'GRADUATION', label: 'Graduation', icon: GraduationCap, serviceName: 'Graduation' },
  { id: 'HOUSEWARMING', label: 'Housewarming', icon: House, serviceName: 'Housewarming' },
  { id: 'CONCERTS', label: 'Concerts', icon: Music2, serviceName: 'Concerts' }
];

export const CURATED_PORTFOLIO = [
  // ==========================================
  // 1. WEDDING (3 Cards)
  // ==========================================
  {
    id: 'wdd-01',
    title: 'Beautiful Wedding Celebration',
    service: 'Wedding',
    serviceKey: 'WEDDING',
    eventType: 'BALLROOM WEDDING',
    date: 'Jun 14, 2025',
    venue: 'Ethiopian Skylight Hotel, Addis Ababa',
    location: 'Addis Ababa',
    guestCount: '550 Guests',
    image: '/images/hero-wedding.jpg',
    featured: true,
    leadCoordinator: 'Sara Haile (Senior Lead Producer)',
    caption: 'A breathtaking ballroom wedding uniting two families with opulent floral architecture, a 6-meter couple dais adorned with fresh white roses, and seamless VIP chauffeur convoy logistics.',
    deliveredServices: [
      'Couple Dais & Floral Stage Architecture',
      'VIP Mercedes Chauffeur Convoy',
      'Bilingual Master of Ceremonies',
      'Multi-Camera 4K Live Broadcast'
    ],
    highlights: [
      '6-meter couple dais with 3,500 hand-pinned fresh white roses',
      'Traditional Melse ceremonial stage with custom royal Habesha backdrop',
      'Zero-latency audio engineering for 550 guests and 14 live performers'
    ]
  },
  {
    id: 'wdd-02',
    title: 'Intimate Botanical Garden Wedding',
    service: 'Wedding',
    serviceKey: 'WEDDING',
    eventType: 'GARDEN WEDDING',
    date: 'Sep 22, 2025',
    venue: 'Gullele Botanical Garden Vista Lawn',
    location: 'Addis Ababa',
    guestCount: '140 Guests',
    image: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: 'An open-air romantic ceremony under natural eucalyptus canopies featuring bespoke wooden benches, acoustic violin accompaniment, and an organic champagne greeting lounge.',
    deliveredServices: [
      'Open-Air Floral Archway',
      'Acoustic String Violin Duo',
      'Lawn Lounge Scenography',
      'Champagne Welcome Protocol'
    ],
    highlights: [
      'Eucalyptus canopy ceremony arch draped in champagne chiffon',
      'Live acoustic violin procession welcoming bride and entourage',
      'Gourmet finger-food reception on manicured rolling lawn'
    ]
  },
  {
    id: 'wdd-03',
    title: 'Royal Habesha Seregit & Cultural Melse',
    service: 'Wedding',
    serviceKey: 'WEDDING',
    eventType: 'MELSE CEREMONY',
    date: 'Nov 08, 2025',
    venue: 'Sheraton Addis, Lalibela Ballroom',
    location: 'Addis Ababa',
    guestCount: '400 Guests',
    image: '/images/hero-wedding-blend.png',
    featured: true,
    leadCoordinator: 'Dawit Kebede',
    caption: 'Traditional Melse celebration featuring authentic golden Kaba regalia, hand-embroidered royal Tibeb drapery, ceremonial Tej flutes, and folkloric live escort dancers.',
    deliveredServices: [
      'Traditional Royal Kaba Attire Sets',
      'Imperial Tibeb Fabric Staging',
      'Ceremonial Horn & Tej Toast Service',
      'Folkloric Welcoming Dancers'
    ],
    highlights: [
      'Custom gold-embroidered velvet Kaba capes designed exclusively for the couple',
      'Synchronized candle procession welcoming family elders into the hall',
      'Traditional clay Tej servers and commemorative carved wooden cups'
    ]
  },

  // ==========================================
  // 2. BIRTHDAY (3 Cards)
  // ==========================================
  {
    id: 'btd-01',
    title: 'Birthday Party Celebration',
    service: 'Birthday',
    serviceKey: 'BIRTHDAY',
    eventType: 'MILESTONE BIRTHDAY',
    date: 'May 10, 2025',
    venue: 'Hyatt Regency Addis Ababa, Central Courtyard',
    location: 'Addis Ababa',
    guestCount: '160 Guests',
    image: '/images/service-birthday.jpg',
    featured: true,
    leadCoordinator: 'Helen Tadesse',
    caption: 'A radiant 50th birthday dinner featuring warm amber lighting, mirrored gold banquet tables, a bespoke 4-tier cake, and curated live jazz quartet entertainment.',
    deliveredServices: [
      'Gold Mirror Table Scenography',
      'Custom 4-Tier Patisserie Cake',
      'Live Jazz Quartet Entertainment',
      'Fine Art Keepsake Portrait Corner'
    ],
    highlights: [
      'Gold mirror tables with custom engraved acrylic menus for every guest',
      'Synchronized midnight sparkler path and champagne toast',
      'Fine art portrait corner with on-demand instant keepsake prints'
    ]
  },
  {
    id: 'btd-02',
    title: 'Enchanted Garden 1st Birthday Party',
    service: 'Birthday',
    serviceKey: 'BIRTHDAY',
    eventType: 'KIDS BIRTHDAY',
    date: 'Jul 18, 2025',
    venue: 'Old Airport Private Villa Grounds',
    location: 'Addis Ababa',
    guestCount: '90 Guests',
    image: 'https://images.unsplash.com/photo-1530103862676-de8c9debad1d?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Dawit Kebede',
    caption: 'Whimsical garden birthday wonderland featuring pastel organic balloon arches, child-safe soft play playgrounds, custom dessert tables, and interactive entertainers.',
    deliveredServices: [
      'Organic 12-Meter Balloon Garland',
      'Soft Play Area & Certified Attendants',
      'Custom Theme Cake & Cupcake Tower',
      'Magic Show & Face Painting Artists'
    ],
    highlights: [
      '12-meter organic balloon arch with custom pastel safari elements',
      'Dedicated child-safe fenced soft play zone with cushioned flooring',
      'Keepsake fingerprint canvas signed by all family and friends'
    ]
  },
  {
    id: 'btd-03',
    title: 'Neon Glow Sweet Sixteen Dance Bash',
    service: 'Birthday',
    serviceKey: 'BIRTHDAY',
    eventType: 'TEEN CELEBRATION',
    date: 'Aug 29, 2025',
    venue: 'Bole Rooftop Lounge & Sky Terrace',
    location: 'Addis Ababa',
    guestCount: '110 Guests',
    image: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Sara Haile',
    caption: 'Electrifying neon birthday bash with custom LED typography photo backdrops, molecular mocktail bar, club lighting fixtures, and live youth DJ sets.',
    deliveredServices: [
      'Custom Neon LED Name Monogram',
      'Live DJ & Moving Head Intelligent Beams',
      'Molecular Signature Mocktail Bar',
      '360 Slow-Motion Video Booth'
    ],
    highlights: [
      'Custom neon typography centerpiece illuminating the photo lounge',
      'Interactive non-alcoholic smoke mocktails tailored for youth guests',
      'Dynamic light show synchronized to playlist drops'
    ]
  },

  // ==========================================
  // 3. SHIMGLINA (3 Cards)
  // ==========================================
  {
    id: 'shm-01',
    title: 'Shimglina Celebration',
    service: 'Shimglina',
    serviceKey: 'SHIMGLINA',
    eventType: 'TRADITIONAL ELDERS BLESSING',
    date: 'Apr 27, 2025',
    venue: 'Old Airport Private Residence, Addis Ababa',
    location: 'Hawassa',
    guestCount: '95 Guests',
    image: '/images/service-shimglina.jpg',
    featured: true,
    leadCoordinator: 'Dawit Kebede (Operations Lead)',
    caption: 'An intimate and culturally reverent Shimglina ceremony uniting two families. Bespoke leather seating for elders, hand-woven Tibeb rugs, authentic clay jebena coffee roasting bar, and an exquisite traditional buffet.',
    deliveredServices: [
      'Cultural Protocol Seating Staging',
      'Artisanal Jebena Coffee Ceremony',
      'Elder Council VIP Lounge',
      'Authentic Ethiopian Feast Buffet'
    ],
    highlights: [
      'Respectful seating protocol honoring 18 family elders with traditional cushions',
      'Freshly roasted Sidama coffee beans served with kiremt popcorn and herbs',
      'Private acoustic sound amplification preserving intimate conversation volume'
    ]
  },
  {
    id: 'shm-02',
    title: 'Modern Shimglina & Engagement Soirée',
    service: 'Shimglina',
    serviceKey: 'SHIMGLINA',
    eventType: 'ENGAGEMENT CEREMONY',
    date: 'Oct 15, 2025',
    venue: 'Radisson Blu Hotel, Foyer & Ballroom',
    location: 'Addis Ababa',
    guestCount: '150 Guests',
    image: 'https://images.unsplash.com/photo-1511795409834-ef04bbd61622?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Sara Haile',
    caption: 'A seamless blend of traditional elder negotiations followed by a formal ring ceremony, champagne reception, and fine Ethiopian-fusion dinner.',
    deliveredServices: [
      'Dual Protocol Stage Architecture',
      'Formal Ring Presentation Pedestal',
      'Family Gift Exchange Logistics',
      'Buffet Banquet Dining Service'
    ],
    highlights: [
      'Bilingual coordinator coordinating transition from negotiation to celebration',
      'Custom gold-leaf prayer shawls gifted to respected elder delegates',
      'Comprehensive 4K video recording capturing heartfelt family speeches'
    ]
  },
  {
    id: 'shm-03',
    title: 'Intimate Family Hearth Shimglina Gathering',
    service: 'Shimglina',
    serviceKey: 'SHIMGLINA',
    eventType: 'FAMILY ALLIANCE',
    date: 'Dec 05, 2025',
    venue: 'CMC Summit Private Compound Villa',
    location: 'Addis Ababa',
    guestCount: '60 Guests',
    image: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: 'A cozy home-based ceremony featuring authentic low-mesob dining, ceremonial hand-washing ewers, spiced honey wine, and acoustic Kirar musicians.',
    deliveredServices: [
      'Low Mesob Cultural Dining Layout',
      'Silver Hand-Washing Protocol',
      'Authentic Tej Wine Decanting',
      'Acoustic Kirar & Masinqo Duo'
    ],
    highlights: [
      'Residential transformation preserving sacred warmth of family hospitality',
      'Traditional silver ewers and basins for ceremonial pre-meal cleansing',
      'Unobtrusive lapel microphones capturing private elder blessing words'
    ]
  },

  // ==========================================
  // 4. FUNERAL SUPPORT (3 Cards)
  // ==========================================
  {
    id: 'fnr-01',
    title: 'Solemn Cathedral Memorial & Tazia Service',
    service: 'Funeral',
    serviceKey: 'FUNERAL_SUPPORT',
    eventType: 'MEMORIAL SERVICE',
    date: 'Jan 12, 2025',
    venue: 'Holy Trinity Cathedral Memorial Hall',
    location: 'Addis Ababa',
    guestCount: '380 Guests',
    image: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=1200&q=80',
    featured: true,
    leadCoordinator: 'Dawit Kebede (Operations Lead)',
    caption: 'A dignified, serene memorial environment respecting sacred customs. Structured visitor flow, white floral tributes, quiet sound amplification, and comfort refreshments.',
    deliveredServices: [
      'White Floral Tribute Arrangements',
      'Reverent Seating & Visitor Flow Ushers',
      'Quiet Lapel Sound Amplification',
      'Continuous Tea, Coffee & Water Stations'
    ],
    highlights: [
      'Reverent atmosphere supporting grieving family with zero logistical stress',
      'Dignified management of 380 condolence visitors across morning assembly',
      'Custom silver prayer frames and memorial guest registries'
    ]
  },
  {
    id: 'fnr-02',
    title: 'Residential Tazia Tent & Vigil Support',
    service: 'Funeral',
    serviceKey: 'FUNERAL_SUPPORT',
    eventType: 'TAZIA VIGIL',
    date: 'Mar 04, 2025',
    venue: 'Bole Atlas Residential Compound',
    location: 'Addis Ababa',
    guestCount: '220 Guests',
    image: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Sara Haile',
    caption: 'Rapid same-day mobilization of heavy-duty covered mourning tents, heated seating, 24/7 tea/coffee catering, and quiet perimeter lighting for family comfort.',
    deliveredServices: [
      'Heavy-Duty Weatherproof Tent Rigging',
      'Perimeter Space Heaters & Night Glow',
      '24/7 Continuous Coffee & Tea Service',
      'Condolence Registry Management'
    ],
    highlights: [
      'Installed within 4 hours of notification with complete perimeter carpeting',
      'Dedicated day and night hospitality attendants on-site continuously',
      'Discreet waste management and family privacy screen partitions'
    ]
  },
  {
    id: 'fnr-03',
    title: 'Celebration of Life Tribute Ceremony',
    service: 'Funeral',
    serviceKey: 'FUNERAL_SUPPORT',
    eventType: 'LIFE TRIBUTE',
    date: 'May 26, 2025',
    venue: 'Hilton Addis Ababa, Menelik Hall',
    location: 'Addis Ababa',
    guestCount: '260 Guests',
    image: 'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: 'A heartfelt commemorative gathering celebrating a lifetime of leadership and family love. High-definition retrospective video wall, printed tribute booklets, and acoustic strings.',
    deliveredServices: [
      'Biographical Retrospective Video Wall',
      'Custom Printed Memorial Booklets',
      'Acoustic String & Harp Trio',
      'Buffet Reception for Condolence Guests'
    ],
    highlights: [
      'Moving 20-minute digital retrospective video produced by our media crew',
      'Hardcover foil-embossed commemorative tribute books for all attendees',
      'Gentle acoustic string ensemble performing sacred soothing melodies'
    ]
  },

  // ==========================================
  // 5. CATERING (3 Cards)
  // ==========================================
  {
    id: 'cat-01',
    title: 'Grand Festive Buffet Banquet',
    service: 'Catering',
    serviceKey: 'CATERING',
    eventType: 'BANQUET BUFFET',
    date: 'Feb 14, 2025',
    venue: 'Addis Ababa Golf Club, Terrace Lawn',
    location: 'Addis Ababa',
    guestCount: '380 Guests',
    image: 'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1200&q=80',
    featured: true,
    leadCoordinator: 'Dawit Kebede',
    caption: 'A culinary showcase balancing authentic Ethiopian delicacies with international gourmet fare. Dual buffet lines, live chef carving stations, and white-glove waitstaff.',
    deliveredServices: [
      'Dual-Line Ethiopian & Western Buffets',
      'Live Prime Beef Carving Station',
      'Chafing Dish Temperature Monitoring',
      '14 Professional White-Glove Waitstaff'
    ],
    highlights: [
      'Traditional Doro Wat, Siga Wat, and Shiro cooked by master Ethiopian cooks',
      'Freshly baked European pastries, artisanal breads, and cheese boards',
      'Zero buffet queues with synchronized table dispatching protocol'
    ]
  },
  {
    id: 'cat-02',
    title: 'Diplomatic 3-Course Plated Luncheon',
    service: 'Catering',
    serviceKey: 'CATERING',
    eventType: 'PLATED VIP DINING',
    date: 'Apr 09, 2025',
    venue: 'UN-ECA Conference Center VIP Dining Room',
    location: 'Addis Ababa',
    guestCount: '130 Guests',
    image: 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Sara Haile',
    caption: 'Precision 3-course plated VIP lunch for international delegates. Strict dietary catering (halal, vegan, gluten-free), fine porcelain, and synchronized silver service.',
    deliveredServices: [
      'Synchronized 3-Course Plated Service',
      'Sommelier Wine & Mocktail Pairings',
      'Individual Dietary Customization',
      'Custom Calligraphy Menu Booklets'
    ],
    highlights: [
      'Synchronized dish presentation served to 130 dignitaries in under 7 minutes',
      'Gourmet Ethiopian Rift Valley beef paired with seasonal organic vegetables',
      'Impeccable diplomatic service etiquette adhering to UN state protocol'
    ]
  },
  {
    id: 'cat-03',
    title: 'Artisan Canapés & Cocktail Reception',
    service: 'Catering',
    serviceKey: 'CATERING',
    eventType: 'COCKTAIL RECEPTION',
    date: 'Jun 30, 2025',
    venue: 'Alliance Ethio-Française Garden Pavilion',
    location: 'Addis Ababa',
    guestCount: '190 Guests',
    image: 'https://images.unsplash.com/photo-1533777857889-4be7c70e33f7?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: 'Roaming waitstaff passing 14 sweet and savory finger foods, cold-press hibiscus spritzers, Ethiopian coffee dessert shooters, and live flambé crepes.',
    deliveredServices: [
      'Passed Artisanal Hors d’Oeuvres',
      'Cold-Press Botanical Spritzer Bar',
      'Live Crepe & Dessert Flambé Bar',
      'Gourmet Fruit & Cheese Mesob Displays'
    ],
    highlights: [
      '14 savory bite creations including Kitfo tartlets and smoked salmon crostini',
      'Signature cocktail spritz infused with Ethiopian rosemary and cardamoms',
      'Attentive roving service ensuring guests never hold an empty glass'
    ]
  },

  // ==========================================
  // 6. DECORATION (3 Cards)
  // ==========================================
  {
    id: 'dec-01',
    title: 'Event Decoration',
    service: 'Decoration',
    serviceKey: 'DECORATION',
    eventType: 'BALLROOM STYLING',
    date: 'Mar 15, 2025',
    venue: 'Millennium Hall VIP Pavilion, Addis Ababa',
    location: 'Addis Ababa',
    guestCount: '500 Guests',
    image: '/images/service-decor.jpg',
    featured: true,
    leadCoordinator: 'Helen Tadesse (Design Director)',
    caption: 'A show-stopping stage transformation with suspended crystal chandeliers, imported white orchids, mirrored runway aisle, and floor-to-ceiling velvet drapery.',
    deliveredServices: [
      'Suspended Crystal Chandelier Rigging',
      'Imported Dutch Peonies & Orchids',
      'Illuminated Mirrored Runway Aisle',
      'Full-Room Velvet Fabric Draping'
    ],
    highlights: [
      'Suspended floral ceiling structure with 18 cascading crystal chandeliers',
      'Seamless mirror aisle with illuminated ambient edge glow',
      'Hand-crafted gold floral urns on custom plinths'
    ]
  },
  {
    id: 'dec-02',
    title: 'Boho-Chic Pampas & Garden Styling',
    service: 'Decoration',
    serviceKey: 'DECORATION',
    eventType: 'GARDEN DECOR',
    date: 'Jul 04, 2025',
    venue: 'Entoto Forest Sanctuary Pavilion',
    location: 'Addis Ababa',
    guestCount: '130 Guests',
    image: 'https://images.unsplash.com/photo-1465495976277-4387d4b0b4c6?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Sara Haile',
    caption: 'Earthy warmth blending fluffy pampas grass, hand-thrown terracotta vessels, rattan lounge clusters, and a 30-meter fairy light tunnel entry.',
    deliveredServices: [
      'Natural Pampas Grass Installations',
      'Handcrafted Terracotta Urns & Pots',
      'Rattan Lounge Furniture Ensembles',
      'Fairy Light Tunnel Entrance Canopy'
    ],
    highlights: [
      'Warm neutral earth tones harmonizing with indigenous eucalyptus trees',
      'Hand-thrown Ethiopian clay urns filled with dried wheat and desert roses',
      '30-meter fairy light entrance canopy creating romantic twilight ambiance'
    ]
  },
  {
    id: 'dec-03',
    title: 'Architectural Geometric Stage Styling',
    service: 'Decoration',
    serviceKey: 'DECORATION',
    eventType: 'CORPORATE STYLING',
    date: 'Sep 19, 2025',
    venue: 'Sheraton Addis, Gasera Hall',
    location: 'Addis Ababa',
    guestCount: '340 Guests',
    image: 'https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Dawit Kebede',
    caption: 'Contemporary architectural corporate stage with matte-black laser facets, integrated brand LED backlight channels, and white floral table arrangements.',
    deliveredServices: [
      'Laser-Cut Geometric 3D Stage Facets',
      'Integrated LED Backlight Ribbons',
      'Monochromatic White Floral Centerpieces',
      'Acoustic Velvet Room Draping'
    ],
    highlights: [
      'Crisp contemporary corporate lines customized to event brand identity',
      'Integrated edge-lit stage panels synchronized to speaker walk-in music',
      'Acoustically sound draping eliminating hall reverberation'
    ]
  },

  // ==========================================
  // 7. PHOTOGRAPHY (3 Cards)
  // ==========================================
  {
    id: 'pht-01',
    title: 'Photography Session',
    service: 'Photography',
    serviceKey: 'PHOTOGRAPHY',
    eventType: 'WEDDING CINEMA',
    date: 'Feb 20, 2025',
    venue: 'Unity Park & Skylight Grand Hotel',
    location: 'Addis Ababa',
    guestCount: '350 Guests',
    image: '/images/service-photo.jpg',
    featured: true,
    leadCoordinator: 'Sara Haile',
    caption: 'Master 4K cinema cameras, licensed drone aerials, same-day highlight reel screened during the banquet, and an archival hand-bound Italian leather photo book.',
    deliveredServices: [
      'Dual 4K Cinema Camera Crew',
      'Licensed Drone Aerial Cinematography',
      'Same-Day Banquet Teaser Video Edit',
      'Hand-Bound Leather Heirloom Album'
    ],
    highlights: [
      'Editorial photo session inside historic Unity Park imperial grounds',
      'Same-day 3-minute highlight film edited and screened at dinner',
      'Online cloud gallery delivered in 14 days with raw footage backup'
    ]
  },
  {
    id: 'pht-02',
    title: 'Executive Multi-Camera Media Broadcast',
    service: 'Photography',
    serviceKey: 'PHOTOGRAPHY',
    eventType: 'BROADCAST & STREAM',
    date: 'May 02, 2025',
    venue: 'African Union Conference Hall',
    location: 'Addis Ababa',
    guestCount: '500 Guests',
    image: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Dawit Kebede',
    caption: '4-camera broadcast switcher, simultaneous Zoom and YouTube high-bitrate streaming, teleprompter integration, and instant press-ready high-res photos.',
    deliveredServices: [
      '4-Camera Live Broadcast Switcher Unit',
      'Simultaneous Multi-Platform HD Stream',
      'Stage Teleprompter System',
      'Press-Ready Instant Photo Delivery'
    ],
    highlights: [
      'Zero-lag 1080p live stream broadcast across international news feeds',
      'High-speed media handoff to press journalists within 20 minutes of keynotes',
      'Redundant audio lines taken straight from master conference sound desk'
    ]
  },
  {
    id: 'pht-03',
    title: 'Traditional Heritage Portrait Session',
    service: 'Photography',
    serviceKey: 'PHOTOGRAPHY',
    eventType: 'HERITAGE PORTRAITS',
    date: 'Aug 11, 2025',
    venue: 'Private Residence & Gardens, Addis Ababa',
    location: 'Addis Ababa',
    guestCount: '80 Guests',
    image: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: 'Tender documentation of family elders, authentic Habesha Kemis textures, high-fidelity blessing speech recording, and museum-grade canvas portrait prints.',
    deliveredServices: [
      'Formal Studio Softbox Portrait Rig',
      'Discreet Wireless Lapel Audio Recording',
      'Elder Blessing Video Documentary',
      'Museum-Grade Canvas Wall Prints'
    ],
    highlights: [
      'Tender capture of elder blessing speeches without interfering in the moment',
      'Master softbox studio portrait setup for multi-generational family photos',
      'Archival canvas print sets presented in bespoke hardwood frames'
    ]
  },

  // ==========================================
  // 8. SOUND & ENTERTAINMENT (3 Cards)
  // ==========================================
  {
    id: 'snd-01',
    title: 'Concert-Grade Acoustic Line Array Rig',
    service: 'Sound & Entertainment',
    serviceKey: 'SOUND_ENTERTAINMENT',
    eventType: 'CONCERT AUDIO',
    date: 'Jan 25, 2025',
    venue: 'Sheraton Addis, Lalibela Ballroom',
    location: 'Addis Ababa',
    guestCount: '450 Guests',
    image: '/images/service-sound.jpg',
    featured: true,
    leadCoordinator: 'Dawit Kebede',
    caption: 'Dual suspended JBL line array clusters, 24 intelligent moving head wash lights, digital sound console with master engineer, and wireless Shure mics.',
    deliveredServices: [
      'JBL VTX Line Array Sound Clusters',
      '24 Moving Head Intelligent Beams',
      'Digital 32-Channel Mixing Console',
      'Shure Axient Digital Wireless Mics'
    ],
    highlights: [
      'Zero-feedback crystal-clear vocal projection throughout the entire ballroom',
      'Dynamic entrance light cues synchronized to bridal march music',
      'Dedicated uninterruptible power supply and silent backup generator'
    ]
  },
  {
    id: 'snd-02',
    title: 'Live Ethio-Jazz Ensemble Performance',
    service: 'Sound & Entertainment',
    serviceKey: 'SOUND_ENTERTAINMENT',
    eventType: 'LIVE ENSEMBLE',
    date: 'Jun 20, 2025',
    venue: 'Ghion Hotel Outdoor Garden Terrace',
    location: 'Addis Ababa',
    guestCount: '320 Guests',
    image: '/images/service-entertainment.jpg',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: '8-piece Ethio-jazz brass band, traditional Kirar and Masinqo virtuosos, high-energy Eskista dancers, and vintage warm tube stage lighting.',
    deliveredServices: [
      '8-Piece Live Brass & Traditional Band',
      'Professional Eskista Cultural Dancers',
      'Multi-Channel In-Ear Monitoring Rig',
      'Warm Vintage Stage Parcan Lighting'
    ],
    highlights: [
      'Mesmerizing fusion of modern brass with traditional Ethiopian strings',
      'High-energy Eskista performance engaging all 320 guests on the floor',
      'Balanced multi-channel acoustic mix tuned specifically for garden air'
    ]
  },
  {
    id: 'snd-03',
    title: 'Celebrity DJ Arena Showcase & Cold Sparks',
    service: 'Sound & Entertainment',
    serviceKey: 'SOUND_ENTERTAINMENT',
    eventType: 'DJ & CLUB FX',
    date: 'Oct 31, 2025',
    venue: 'Skylight Hotel Sky Lounge',
    location: 'Addis Ababa',
    guestCount: '230 Guests',
    image: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Sara Haile',
    caption: 'Top-tier club DJ rig with dual 18-inch subwoofers, full-color RGB laser projectors, indoor-safe cold spark pyrotechnics, and dry-ice cloud dance floor.',
    deliveredServices: [
      'Pioneer DJ Nexus Touring Rig',
      'Indoor Cold Spark Pyrotechnics',
      'RGB Laser Scanning Projectors',
      'Dry Ice Low-Fog Cloud Machine'
    ],
    highlights: [
      'Heavy bass subwoofers tuned for tight thump without ear fatigue',
      'Indoor-safe cold spark fountains firing during peak musical drops',
      'Dancing on the clouds dry-ice effect covering floor during first dance'
    ]
  },

  // ==========================================
  // 9. TENT & SEATING (3 Cards)
  // ==========================================
  {
    id: 'tnt-01',
    title: 'Alpine High-Peak Marquee Pavilion',
    service: 'Tent & Seating',
    serviceKey: 'TENTS_SEATING',
    eventType: 'MARQUEE PAVILION',
    date: 'Apr 14, 2025',
    venue: 'Entoto Mountain Vista Grounds',
    location: 'Addis Ababa',
    guestCount: '500 Guests',
    image: '/images/service-tent.jpg',
    featured: true,
    leadCoordinator: 'Dawit Kebede',
    caption: 'Commercial-grade engineered aluminum frame tent with raised finished hardwood flooring, panoramic French window sidewalls, and ducted climate heaters.',
    deliveredServices: [
      'Heavy-Duty Aluminum Frame Structure',
      'Solid Raised Wooden Floor Sub-Base',
      'Clear Panoramic French Window Walls',
      'Ducted Diesel Space Heaters'
    ],
    highlights: [
      'Completely weather-sealed structure withstanding mountain wind and rain',
      'Level raised hardwood flooring supporting high-heel banquet walking',
      'Crystal-clear panoramic window walls gazing onto eucalyptus forest vistas'
    ]
  },
  {
    id: 'tnt-02',
    title: 'Gold Chiavari Luxury Banquet Seating',
    service: 'Tent & Seating',
    serviceKey: 'TENTS_SEATING',
    eventType: 'BANQUET SEATING',
    date: 'Jul 28, 2025',
    venue: 'Hyatt Regency Courtyard Garden',
    location: 'Addis Ababa',
    guestCount: '250 Guests',
    image: 'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Sara Haile',
    caption: '250 authentic hardwood gold Chiavari chairs with padded cushions, 10-person round banquet tables, and floor-length heavy silk damask tablecloths.',
    deliveredServices: [
      '250 Gold Hardwood Chiavari Chairs',
      'Padded White Leatherette Cushions',
      'Round 10-Person Banquet Tables',
      'Floor-Length Damask Silk Table Linens'
    ],
    highlights: [
      'Immaculate scratch-free gold Chiavari chairs with ergonomic cushioned bases',
      'Floor-length heavy damask tablecloths draped with precision symmetry',
      'Spacious 2-meter table corridors meeting safety and accessibility guidelines'
    ]
  },
  {
    id: 'tnt-03',
    title: 'Clear-Span Transparent Starlight Pavilion',
    service: 'Tent & Seating',
    serviceKey: 'TENTS_SEATING',
    eventType: 'CLEAR TENT',
    date: 'Nov 17, 2025',
    venue: 'Old Airport Embassy Residence Lawns',
    location: 'Addis Ababa',
    guestCount: '210 Guests',
    image: 'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Dawit Kebede',
    caption: '100% transparent PVC roof canopy illuminated by 10,000 warm starlight fairy bulbs, high-gloss white lacquer dance floor, and whisper-quiet power generators.',
    deliveredServices: [
      '100% Transparent German PVC Roof',
      '10,000 Starlight Fairy Bulb Net',
      'High-Gloss White Lacquer Dance Floor',
      'Whisper-Quiet Remote Power Generator'
    ],
    highlights: [
      'Enchanting view of night sky and stars under illuminated starlight roof',
      'Heavy wind-rated structural trusses anchored securely into turf lawn',
      'Completely self-sufficient power grid isolated from main residence lines'
    ]
  },

  // ==========================================
  // 10. GRADUATION (3 Cards)
  // ==========================================
  {
    id: 'grd-01',
    title: 'Graduation Ceremony',
    service: 'Graduation',
    serviceKey: 'GRADUATION',
    eventType: 'COMMENCEMENT GALA',
    date: 'Jan 30, 2025',
    venue: 'Addis Ababa University, Ras Mekonnen Hall',
    location: 'Addis Ababa',
    guestCount: '420 Guests',
    image: 'https://images.pexels.com/photos/12497061/pexels-photo-12497061.jpeg?auto=compress&cs=tinysrgb&w=1200',
    featured: true,
    leadCoordinator: 'Dawit Kebede',
    caption: 'Official institutional stage rigging, podium crests, diploma presentation dais, multi-screen live projection for proud parents, and cap-and-gown photo booths.',
    deliveredServices: [
      'Official Academic Stage & Lectern Rig',
      'Multi-Screen Live Video Projection',
      'Graduation Cap & Gown Photo Booths',
      'Order of Procession Protocol Ushers'
    ],
    highlights: [
      'Dignified ceremonial staging honoring academic faculty and graduate achievements',
      'Seamless procession flow for 120 graduating honor students',
      'HD multi-screen projection ensuring every family member has a clear view'
    ]
  },
  {
    id: 'grd-02',
    title: 'Medical School Doctorate Banquet',
    service: 'Graduation',
    serviceKey: 'GRADUATION',
    eventType: 'DOCTORATE BANQUET',
    date: 'Jul 12, 2025',
    venue: 'Elilly International Hotel Ballroom',
    location: 'Addis Ababa',
    guestCount: '160 Guests',
    image: 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Sara Haile',
    caption: 'Solemn white coat celebration and Hippocratic oath staging, custom engraved keepsake boxes, 3-course plated dinner, and acoustic piano accompaniment.',
    deliveredServices: [
      'Doctorate White Coat Tribute Dais',
      'Custom Engraved Medallion Keepsakes',
      '3-Course Plated Celebration Dinner',
      'Acoustic Piano & Vocalist Duo'
    ],
    highlights: [
      'Moving Hippocratic oath swearing ceremony with dramatic spotlighting',
      'Tailored dinner service honoring university professors and family elders',
      'Commemorative class portrait gallery displayed at the reception entrance'
    ]
  },
  {
    id: 'grd-03',
    title: 'Family Garden Graduation Celebration',
    service: 'Graduation',
    serviceKey: 'GRADUATION',
    eventType: 'FAMILY CELEBRATION',
    date: 'Sep 05, 2025',
    venue: 'Sarbet Family Compound Garden',
    location: 'Addis Ababa',
    guestCount: '100 Guests',
    image: 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: 'Festive family garden party with gold-and-black balloon archway, custom diploma cake, gourmet Doro Wat and grilled skewers buffet, and guest blessing board.',
    deliveredServices: [
      'Custom Diploma Fondant Cake',
      'Gold & Black Balloon Entrance Arch',
      'Outdoor Barbecue & Ethiopian Buffet',
      'Interactive Guest Signature Canvas'
    ],
    highlights: [
      'Joyful celebration welcoming extended family and neighborhood friends',
      'Interactive blessing canvas where attendees penned advice for the graduate',
      'Fresh pastry and dessert table showcasing degree colors and emblem'
    ]
  },

  // ==========================================
  // 11. HOUSEWARMING (3 Cards)
  // ==========================================
  {
    id: 'hsw-01',
    title: 'Luxury Villa Housewarming & Blessing',
    service: 'Housewarming',
    serviceKey: 'HOUSEWARMING',
    eventType: 'VILLA BLESSING',
    date: 'Feb 08, 2025',
    venue: 'Summit CMC New Luxury Villa',
    location: 'Addis Ababa',
    guestCount: '130 Guests',
    image: 'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1200&q=80',
    featured: true,
    leadCoordinator: 'Sara Haile',
    caption: 'Traditional Orthodox house blessing led by parish clergy, followed by garden terrace cocktails, authentic Ethiopian buffet feast, and fragrant coffee roasting ceremony.',
    deliveredServices: [
      'House Blessing Clergy Protocol',
      'Garden Terrace Cocktail Staging',
      'Authentic Ethiopian Buffet Spread',
      'Fresh Floral Archway at Entrance'
    ],
    highlights: [
      'Traditional Christian house blessing ceremony led by parish priests',
      'Seamless indoor-outdoor garden terrace hospitality and lounge seating',
      'Freshly roasted Sidama coffee ceremony welcoming the very first guests'
    ]
  },
  {
    id: 'hsw-02',
    title: 'Downtown Penthouse Sunset Gathering',
    service: 'Housewarming',
    serviceKey: 'HOUSEWARMING',
    eventType: 'PENTHOUSE SOIRÉE',
    date: 'May 19, 2025',
    venue: 'Kazanchis Executive Towers Penthouse',
    location: 'Addis Ababa',
    guestCount: '75 Guests',
    image: 'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: 'Skyline balcony lounge styling, passed tapas and canapés, sommelier-curated wine tasting station, and smooth chillout ambient DJ melodies.',
    deliveredServices: [
      'Skyline Balcony Lounge Styling',
      'Tapas & Canapé Passing Service',
      'Sommelier Wine Tasting Table',
      'Ambient Chillout Lounge DJ'
    ],
    highlights: [
      'Breathtaking panoramic sunset view of the capital city skyline',
      'Artfully presented contemporary finger-foods and sparkling wine',
      'Acoustic chillout music setting a warm and celebratory tone'
    ]
  },
  {
    id: 'hsw-03',
    title: 'Country Compound Estate Inauguration',
    service: 'Housewarming',
    serviceKey: 'HOUSEWARMING',
    eventType: 'ESTATE OPENING',
    date: 'Aug 24, 2025',
    venue: 'Sebeta Country Compound Grounds',
    location: 'Bishoftu',
    guestCount: '190 Guests',
    image: 'https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Dawit Kebede',
    caption: 'Traditional whole-ox feasting, neighborhood elder blessing protocol, shaded marquee pavilions, and authentic local cultural musicians.',
    deliveredServices: [
      'Traditional Whole-Ox Feasting',
      'Community Blessing Protocol',
      'Outdoor Marquee Shade Tents',
      'Local Cultural Musicians'
    ],
    highlights: [
      'Grand traditional housewarming feasting an entire community with honor',
      'Shaded dining pavilion keeping all 190 guests comfortably seated',
      'Traditional blessings from neighborhood elders with warm heartfelt speeches'
    ]
  },

  // ==========================================
  // 12. CONCERTS (3 Cards)
  // ==========================================
  {
    id: 'cnc-01',
    title: 'Addis Fusion Live Music & Arts Festival',
    service: 'Concerts',
    serviceKey: 'CONCERTS',
    eventType: 'OPEN-AIR FESTIVAL',
    date: 'Mar 28, 2025',
    venue: 'Ghion Hotel Park Festival Grounds',
    location: 'Addis Ababa',
    guestCount: '2,500 Attendees',
    image: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=80',
    featured: true,
    leadCoordinator: 'Dawit Kebede',
    caption: 'Grand festival truss stage, 40-box line array sound system, giant LED video backdrops, VIP viewing decks, and professional crowd barrier and security management.',
    deliveredServices: [
      'Grand Outdoor Festival Truss Stage',
      '40-Box Line Array System & Subs',
      'Giant Stage LED Video Walls',
      'Crowd Control & Paramedic Protocol'
    ],
    highlights: [
      'Electrifying 8-hour live festival featuring 6 top national headliners',
      'Immersive audio coverage reaching 2,500 fans with clarity and punch',
      'Strict safety, paramedic, and crowd control barrier management'
    ]
  },
  {
    id: 'cnc-02',
    title: 'Intimate Candlelit Jazz & Soul Night',
    service: 'Concerts',
    serviceKey: 'CONCERTS',
    eventType: 'ACOUSTIC JAZZ',
    date: 'Jun 06, 2025',
    venue: 'Fendika Cultural Centre',
    location: 'Addis Ababa',
    guestCount: '190 Attendees',
    image: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Helen Tadesse',
    caption: 'Legendary acoustic Kirar and saxophone improvisation, candlelit cabaret tables, warm amber spotlights, and multi-track live audio recording.',
    deliveredServices: [
      'Studio-Quality Acoustic Mics',
      'Warm Amber Stage Spotlights',
      'Seated Cabaret Table Layout',
      'Multi-Track Live Audio Recording'
    ],
    highlights: [
      'Legendary traditional Kirar and Saxophone improvisation sets',
      'Atmospheric candlelit cabaret tables placing audience close to artists',
      'Pristine audio capture recorded for live broadcast release'
    ]
  },
  {
    id: 'cnc-03',
    title: 'Capital Beats Electronic Dance Arena',
    service: 'Concerts',
    serviceKey: 'CONCERTS',
    eventType: 'ELECTRONIC ARENA',
    date: 'Nov 22, 2025',
    venue: 'Millennium Hall Open Plaza',
    location: 'Addis Ababa',
    guestCount: '1,800 Attendees',
    image: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1200&q=80',
    featured: false,
    leadCoordinator: 'Dawit Kebede',
    caption: 'High-voltage electronic dance event with synchronized RGB laser cannons, CO2 cryo jets, heavy sub arrays, and digital RFID wristband ticketing.',
    deliveredServices: [
      'Synchronized RGB Lasers & CO2 Cannons',
      'Heavy Bass Ground-Stack Sub Arrays',
      'VIP Raised Viewing Platforms',
      'RFID Wristband Access Control'
    ],
    highlights: [
      'Spectacular visual effects with 6 synchronized laser scanning systems',
      'Heavy bass sub arrays creating true EDM festival arena experience',
      'Seamless digital RFID wristband ticketing entry for 1,800 attendees'
    ]
  }
];

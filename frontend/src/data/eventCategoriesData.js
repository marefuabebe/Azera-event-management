import {
  Heart,
  Cake,
  Users,
  Bird,
  Music2,
  Briefcase,
  GraduationCap,
  Sparkles,
  Award,
  Baby,
  Home,
  CalendarDays
} from 'lucide-react';

export const EVENT_CATEGORIES = [
  {
    id: 'wedding',
    title: 'Wedding',
    subtitle: 'Luxury Habesha & Modern Celebrations',
    eventType: 'WEDDING',
    prismaEventType: 'WEDDING',
    icon: Heart,
    image: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=85',
    description: 'Comprehensive matrimonial planning, floral architecture, culinary banquets, and cinematic memories crafted with unmatched precision.',
    services: [
      {
        id: 'wed-planning',
        name: 'Full Wedding Planning & Coordination',
        serviceType: 'COORDINATION',
        description: 'Master timeline design, vendor scheduling & day-of coordination. (Management service: does not include catering or decor).',
        estimatedPrice: 65000,
        popular: true
      },
      {
        id: 'wed-decoration',
        name: 'Wedding Decoration & Stage Styling',
        serviceType: 'VENDOR_SERVICE',
        description: 'Couple stage dais, floral backdrops, guest table centerpieces & ambient lighting.',
        estimatedPrice: 85000,
        popular: true
      },
      {
        id: 'wed-catering',
        name: 'Wedding Catering & Banquet Food',
        serviceType: 'VENDOR_SERVICE',
        description: 'Traditional Ethiopian feast (Doro Wat, Kitfo) or buffet dining with full service staff.',
        estimatedPrice: 120000,
        popular: true
      },
      {
        id: 'wed-photo',
        name: 'Wedding Photography & Album',
        serviceType: 'VENDOR_SERVICE',
        description: 'Ceremony coverage, couple portraits & digital gallery with printed photobook.',
        estimatedPrice: 35000
      },
      {
        id: 'wed-video',
        name: 'Wedding Videography & Cinema Film',
        serviceType: 'VENDOR_SERVICE',
        description: 'Multi-camera 4K recording, aerial drone angles & cinematic highlight movie.',
        estimatedPrice: 45000
      },
      {
        id: 'wed-sound',
        name: 'Sound System & Music Setup',
        serviceType: 'VENDOR_SERVICE',
        description: 'Clear sound speaker system, wireless mics for toasts & audio technician.',
        estimatedPrice: 30000
      },
      {
        id: 'wed-tent-seating',
        name: 'Tents, Chairs & Banquet Tables',
        serviceType: 'VENDOR_SERVICE',
        description: 'Weatherproof marquee tents, Chiavari chairs, dining tables & lounge seating.',
        estimatedPrice: 55000
      },
      {
        id: 'wed-transportation',
        name: 'Bridal Car & Guest Transportation',
        serviceType: 'VENDOR_SERVICE',
        description: 'Chauffeur luxury bridal car (Mercedes/van) & family guest shuttles.',
        estimatedPrice: 40000
      },
      {
        id: 'wed-venue',
        name: 'Venue Booking & Space Arrangement',
        serviceType: 'VENDOR_SERVICE',
        description: 'Ballroom or garden reservation, rate negotiation & floorplan permits.',
        estimatedPrice: 50000
      },
      {
        id: 'wed-attire',
        name: 'Wedding Dress & Habesha Kemis Rental',
        serviceType: 'VENDOR_SERVICE',
        description: 'Bridal gowns, hand-woven Habesha Kemis with gold Tilf & groom tuxedos.',
        estimatedPrice: 32000
      }
    ]
  },
  {
    id: 'birthday',
    title: 'Birthday Party',
    subtitle: 'Milestones & Themed Gatherings',
    eventType: 'BIRTHDAY',
    prismaEventType: 'BIRTHDAY',
    icon: Cake,
    image: 'https://images.unsplash.com/photo-1464349153735-7db50ed83c84?auto=format&fit=crop&w=1200&q=85',
    description: 'Joyous birthday celebrations with thematic decor, custom cakes, and lively entertainment for all ages.',
    services: [
      {
        id: 'bday-planning',
        name: 'Birthday Planning & Coordination',
        serviceType: 'COORDINATION',
        description: 'Party timeline design, games coordination & on-site hosting. (Management only; excludes food/cake).',
        estimatedPrice: 20000,
        popular: true
      },
      {
        id: 'bday-decoration',
        name: 'Birthday Thematic Decoration',
        serviceType: 'VENDOR_SERVICE',
        description: 'Custom photo backdrop, welcome sign, table centerpieces & celebration lighting.',
        estimatedPrice: 35000,
        popular: true
      },
      {
        id: 'bday-catering',
        name: 'Birthday Cake & Party Catering',
        serviceType: 'VENDOR_SERVICE',
        description: 'Designer birthday cake, dessert table sweets, savory buffet snacks & drinks.',
        estimatedPrice: 45000,
        popular: true
      },
      {
        id: 'bday-photo-video',
        name: 'Party Photography & Video Recap',
        serviceType: 'VENDOR_SERVICE',
        description: 'Candid party photos, cake-cutting coverage & social media video reel.',
        estimatedPrice: 25000
      },
      {
        id: 'bday-sound',
        name: 'Party Sound System & Music Setup',
        serviceType: 'VENDOR_SERVICE',
        description: 'Compact party speakers, wireless mics for toasts & party dance lighting.',
        estimatedPrice: 18000
      },
      {
        id: 'bday-balloon',
        name: 'Balloon Arches & Garlands',
        serviceType: 'VENDOR_SERVICE',
        description: 'Organic balloon garlands, large numeric foil displays & entrance arches.',
        estimatedPrice: 22000
      },
      {
        id: 'bday-tent-seating',
        name: 'Party Canopy Tents & Seating',
        serviceType: 'VENDOR_SERVICE',
        description: 'Outdoor canopy shade tents, cocktail high-tables & banquet chairs.',
        estimatedPrice: 28000
      }
    ]
  },
  {
    id: 'shimglina',
    title: 'Shimglina (Traditional Ceremony)',
    subtitle: 'Cultural Heritage & Elder Protocol',
    eventType: 'SHIMGLINA',
    prismaEventType: 'SHIMGLINA',
    icon: Users,
    image: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1200&q=85',
    description: 'Respectful cultural stewardship for honorary Ethiopian engagement and elder reconciliation with supreme dignity.',
    services: [
      {
        id: 'shimg-planning',
        name: 'Shimglina Protocol & Coordination',
        serviceType: 'COORDINATION',
        description: 'Habesha protocol guidance, elder welcoming order & ceremony agenda. (Coordination only).',
        estimatedPrice: 25000,
        popular: true
      },
      {
        id: 'shimg-decoration',
        name: 'Traditional Cultural Decoration',
        serviceType: 'VENDOR_SERVICE',
        description: 'Woven cultural carpets, traditional Mesob displays, tapestries & elder seating.',
        estimatedPrice: 38000,
        popular: true
      },
      {
        id: 'shimg-catering',
        name: 'Traditional Feast & Bunna Ceremony',
        serviceType: 'VENDOR_SERVICE',
        description: 'Honorary feast (Kitfo, Doro Wat, Injera), Tej & fresh roasted coffee (Bunna) service.',
        estimatedPrice: 65000,
        popular: true
      },
      {
        id: 'shimg-music',
        name: 'Live Traditional Acoustic Music',
        serviceType: 'VENDOR_SERVICE',
        description: 'Live acoustic performers on Kirar, Masinqo & Kebero for blessing songs.',
        estimatedPrice: 22000
      },
      {
        id: 'shimg-photo-video',
        name: 'Ceremony Photography & Video',
        serviceType: 'VENDOR_SERVICE',
        description: 'Discreet high-definition documentation of elder blessings and family agreements.',
        estimatedPrice: 28000
      },
      {
        id: 'shimg-venue',
        name: 'Cultural Salon or Garden Booking',
        serviceType: 'VENDOR_SERVICE',
        description: 'Private heritage salons, quiet cultural halls or secluded garden grounds.',
        estimatedPrice: 35000
      },
      {
        id: 'shimg-transportation',
        name: 'Elder & Delegate Transportation',
        serviceType: 'VENDOR_SERVICE',
        description: 'Comfortable passenger vans and cars transporting elders and delegates.',
        estimatedPrice: 30000
      }
    ]
  },
  {
    id: 'funeral',
    title: 'Funeral Support',
    subtitle: 'Dignified & Compassionate Logistics',
    eventType: 'FUNERAL_SUPPORT',
    prismaEventType: 'FUNERAL_SUPPORT',
    icon: Bird,
    image: 'https://images.unsplash.com/photo-1596704017254-9b121068fb31?auto=format&fit=crop&w=1200&q=85',
    description: 'Immediate, compassionate logistical relief for families during times of mourning, allowing loved ones to grieve in peace.',
    services: [
      {
        id: 'fun-coordination',
        name: 'Funeral Logistics & Coordination',
        serviceType: 'COORDINATION',
        description: 'On-site coordination: condolence schedules, visitor flow & permit logistics. (Coordination only).',
        estimatedPrice: 20000,
        popular: true
      },
      {
        id: 'fun-tent',
        name: 'Heavy-Duty Mourning Tents',
        serviceType: 'VENDOR_SERVICE',
        description: 'All-weather mourning tents with protective rain walls, side curtains & ground covering.',
        estimatedPrice: 28000,
        popular: true
      },
      {
        id: 'fun-chair',
        name: 'Mourner Seating & Table Setup',
        serviceType: 'VENDOR_SERVICE',
        description: 'Organized seating for 100+ visitors, with cushioned armrests for elders.',
        estimatedPrice: 18000,
        popular: true
      },
      {
        id: 'fun-catering',
        name: 'Comfort Food, Coffee & Tea Service',
        serviceType: 'VENDOR_SERVICE',
        description: 'Continuous tea, Bunna coffee, bottled water, fresh bread & warm comfort meals.',
        estimatedPrice: 40000
      },
      {
        id: 'fun-sound',
        name: 'Memorial PA Sound System',
        serviceType: 'VENDOR_SERVICE',
        description: 'Respectful PA sound system with wireless mics for prayers, eulogies & readings.',
        estimatedPrice: 15000
      },
      {
        id: 'fun-transportation',
        name: 'Hearse Escort & Family Transport',
        serviceType: 'VENDOR_SERVICE',
        description: 'Hearse coordination, family transport vans & cemetery shuttle vehicles.',
        estimatedPrice: 25000
      },
      {
        id: 'fun-photo',
        name: 'Memorial Photography (Optional)',
        serviceType: 'VENDOR_SERVICE',
        description: 'Discreet memorial photography preserving services and tributes upon family request.',
        estimatedPrice: 16000
      }
    ]
  },
  {
    id: 'concert',
    title: 'Concert',
    subtitle: 'Live Music & Spectacle Productions',
    eventType: 'CONCERT',
    prismaEventType: 'OTHER',
    icon: Music2,
    image: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=85',
    description: 'High-energy live music concerts and mega festivals with arena-scale staging, tour-grade line arrays, and visual effects.',
    services: [
      {
        id: 'conc-planning',
        name: 'Concert Production & Management',
        serviceType: 'COORDINATION',
        description: 'Artist call sheets, backstage management, ticketing flow & security plans. (Management only).',
        estimatedPrice: 75000,
        popular: true
      },
      {
        id: 'conc-venue',
        name: 'Stadium or Arena Venue Securing',
        serviceType: 'VENDOR_SERVICE',
        description: 'Stadium or arena lease, perimeter security gates & crowd barrier fences.',
        estimatedPrice: 90000,
        popular: true
      },
      {
        id: 'conc-stage',
        name: 'Concert Stage & LED Backdrop',
        serviceType: 'VENDOR_SERVICE',
        description: 'Aluminum roof trussing, modular raised performance stage & LED backdrop screens.',
        estimatedPrice: 110000,
        popular: true
      },
      {
        id: 'conc-sound',
        name: 'Concert Line-Array Sound System',
        serviceType: 'VENDOR_SERVICE',
        description: 'Arena-scale line-array speakers, subwoofers, stage monitors & certified sound engineers.',
        estimatedPrice: 85000
      },
      {
        id: 'conc-dj-music',
        name: 'Band Backline Gear & DJ Setup',
        serviceType: 'VENDOR_SERVICE',
        description: 'Musician backline gear (drums, amplifiers, keyboards) & DJ mixer decks.',
        estimatedPrice: 50000
      },
      {
        id: 'conc-photo-video',
        name: 'Live Broadcast & Aftermovie Film',
        serviceType: 'VENDOR_SERVICE',
        description: 'Multi-camera live broadcast, crowd crane angles & concert aftermovie film.',
        estimatedPrice: 60000
      },
      {
        id: 'conc-tent-seating',
        name: 'VIP Hospitality Tents & Seating',
        serviceType: 'VENDOR_SERVICE',
        description: 'VIP hospitality marquees, artist green rooms & spectator grandstand seating.',
        estimatedPrice: 65000
      }
    ]
  },
  {
    id: 'corporate',
    title: 'Corporate Events',
    subtitle: 'Conferences, Summits & Galas',
    eventType: 'CORPORATE',
    prismaEventType: 'CORPORATE',
    icon: Briefcase,
    image: 'https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=85',
    description: 'Executive conferences, annual meetings, product debuts, and prestigious gala dinners executed with seamless professionalism.',
    services: [
      {
        id: 'corp-planning',
        name: 'Corporate Event Planning',
        serviceType: 'COORDINATION',
        description: 'Conference run-of-show, speaker logistics & registration desk management. (Management only).',
        estimatedPrice: 45000,
        popular: true
      },
      {
        id: 'corp-meetings',
        name: 'Meeting Audiovisual & Tech Setup',
        serviceType: 'VENDOR_SERVICE',
        description: 'Boardroom digital presentation displays, wireless conference mics & video call AV.',
        estimatedPrice: 28000
      },
      {
        id: 'corp-conferences',
        name: 'Conference Staging & Badging',
        serviceType: 'VENDOR_SERVICE',
        description: 'Plenary keynote staging, presenter teleprompters & digital attendee badge stations.',
        estimatedPrice: 55000,
        popular: true
      },
      {
        id: 'corp-parties',
        name: 'Company Gala & Celebration Planning',
        serviceType: 'COORDINATION',
        description: 'Annual corporate dinner planning, award presentations & entertainment scheduling.',
        estimatedPrice: 50000
      },
      {
        id: 'corp-product-launch',
        name: 'Product Launch Staging & Reveal',
        serviceType: 'VENDOR_SERVICE',
        description: 'Dramatic reveal staging, branded media backdrop wall & spotlight reveal sequence.',
        estimatedPrice: 65000,
        popular: true
      },
      {
        id: 'corp-decoration',
        name: 'Stage Branding & Hall Decoration',
        serviceType: 'VENDOR_SERVICE',
        description: 'Brand-aligned stage backdrops, podium branding & banquet table centerpieces.',
        estimatedPrice: 42000
      },
      {
        id: 'corp-catering',
        name: 'Corporate Catering & Coffee Breaks',
        serviceType: 'VENDOR_SERVICE',
        description: 'Morning/afternoon coffee breaks with pastries, plated lunch or dinner buffet.',
        estimatedPrice: 80000,
        popular: true
      },
      {
        id: 'corp-photo-video',
        name: 'Keynote Photography & Video Recap',
        serviceType: 'VENDOR_SERVICE',
        description: 'Keynote speech coverage, executive portraits & corporate recap video reel.',
        estimatedPrice: 38000
      },
      {
        id: 'corp-sound-stage',
        name: 'Conference PA & Lapel Microphones',
        serviceType: 'VENDOR_SERVICE',
        description: 'Conference PA sound, wireless lapel/podium mics & on-duty audio technician.',
        estimatedPrice: 48000
      },
      {
        id: 'corp-venue',
        name: 'Ballroom & Convention Hall Booking',
        serviceType: 'VENDOR_SERVICE',
        description: '5-star hotel conference hall (Skylight, Sheraton, Hyatt) sourcing & floorplans.',
        estimatedPrice: 52000,
        popular: true
      }
    ]
  },
  {
    id: 'graduation',
    title: 'Graduation Parties',
    subtitle: 'Academic Honors & Family Pride',
    eventType: 'GRADUATION',
    prismaEventType: 'OTHER',
    icon: GraduationCap,
    image: 'https://images.unsplash.com/photo-1523050854058-8df90110c9f1?auto=format&fit=crop&w=1200&q=85',
    description: 'Celebrate academic achievements with family banquets, graduate podiums, and festive celebration decor.',
    services: [
      {
        id: 'grad-planning',
        name: 'Graduation Party Planning',
        serviceType: 'COORDINATION',
        description: 'Celebration timeline, family toast order & guest welcoming flow. (Coordination only).',
        estimatedPrice: 18000,
        popular: true
      },
      {
        id: 'grad-decoration',
        name: 'Graduation Thematic Decoration',
        serviceType: 'VENDOR_SERVICE',
        description: 'University color themes, photo banners of the graduate & balloon arches.',
        estimatedPrice: 30000,
        popular: true
      },
      {
        id: 'grad-catering',
        name: 'Graduation Cake & Buffet Catering',
        serviceType: 'VENDOR_SERVICE',
        description: 'Graduation cap designer cake, family buffet luncheon or dinner & drink bar.',
        estimatedPrice: 42000,
        popular: true
      },
      {
        id: 'grad-photo-video',
        name: 'Graduate Photography & Video',
        serviceType: 'VENDOR_SERVICE',
        description: 'Formal cap-and-gown family portraits & celebration video recap.',
        estimatedPrice: 24000
      },
      {
        id: 'grad-sound',
        name: 'Sound System & Toast Microphones',
        serviceType: 'VENDOR_SERVICE',
        description: 'Sound system with wireless microphones for family toasts and music.',
        estimatedPrice: 18000
      },
      {
        id: 'grad-stage',
        name: 'Presentation Stage & Speech Podium',
        serviceType: 'VENDOR_SERVICE',
        description: 'Elevated speech stage, presentation podium & celebration photo backdrop.',
        estimatedPrice: 22000
      },
      {
        id: 'grad-tent-seating',
        name: 'Backyard Canopy Tents & Seating',
        serviceType: 'VENDOR_SERVICE',
        description: 'Backyard marquee canopy tents, banquet dining tables & chairs.',
        estimatedPrice: 26000
      }
    ]
  },
  {
    id: 'engagement',
    title: 'Engagement Parties',
    subtitle: 'Romantic Proposals & Ring Exchanges',
    eventType: 'ENGAGEMENT',
    prismaEventType: 'OTHER',
    icon: Sparkles,
    image: 'https://images.unsplash.com/photo-1515934751635-c81c6bc9a2d8?auto=format&fit=crop&w=1200&q=85',
    description: 'Romantic proposal settings and stylish ring exchange celebrations surrounded by beloved family and friends.',
    services: [
      {
        id: 'eng-planning',
        name: 'Engagement Party Coordination',
        serviceType: 'COORDINATION',
        description: 'Proposal timing, ring reveal choreography & dinner timeline. (Coordination only).',
        estimatedPrice: 22000,
        popular: true
      },
      {
        id: 'eng-decoration',
        name: 'Romantic Floral Decoration',
        serviceType: 'VENDOR_SERVICE',
        description: 'Romantic floral arch, candlelit walkway & illuminated marquee letters.',
        estimatedPrice: 38000,
        popular: true
      },
      {
        id: 'eng-catering',
        name: 'Dinner Buffet & Toast Bar',
        serviceType: 'VENDOR_SERVICE',
        description: 'Dinner buffet or plated service, toast bar, appetizer canapes & dessert.',
        estimatedPrice: 48000,
        popular: true
      },
      {
        id: 'eng-photo-video',
        name: 'Couple Photography & Cinema Teaser',
        serviceType: 'VENDOR_SERVICE',
        description: 'Couple golden-hour photoshoot, proposal reaction shots & cinema teaser.',
        estimatedPrice: 28000
      },
      {
        id: 'eng-sound',
        name: 'Romantic Music & Sound Setup',
        serviceType: 'VENDOR_SERVICE',
        description: 'Romantic sound system, speech microphone for proposal toasts & mood lighting.',
        estimatedPrice: 20000
      },
      {
        id: 'eng-venue',
        name: 'Rooftop or Garden Venue Booking',
        serviceType: 'VENDOR_SERVICE',
        description: 'Private rooftop terrace, lakeside lodge or boutique garden venue booking.',
        estimatedPrice: 35000
      },
      {
        id: 'eng-tent-seating',
        name: 'Boho Canopy & Lounge Seating',
        serviceType: 'VENDOR_SERVICE',
        description: 'Outdoor bohemian canopy tent, comfortable lounge seating & hanging lanterns.',
        estimatedPrice: 25000
      }
    ]
  },
  {
    id: 'anniversary',
    title: 'Anniversary Celebrations',
    subtitle: 'Love Milestones & Vow Renewals',
    eventType: 'ANNIVERSARY',
    prismaEventType: 'ANNIVERSARY',
    icon: Award,
    image: 'https://images.unsplash.com/photo-1532712938310-34cb3982ef74?auto=format&fit=crop&w=1200&q=85',
    description: 'Honoring marriage milestones with refined romance, commemorative tributes, and vow renewals.',
    services: [
      {
        id: 'anniv-planning',
        name: 'Anniversary & Vow Renewal Planning',
        serviceType: 'COORDINATION',
        description: 'Vow renewal program, tribute speeches & slideshow timing. (Coordination only).',
        estimatedPrice: 22000,
        popular: true
      },
      {
        id: 'anniv-decoration',
        name: 'Silver & Gold Floral Decor',
        serviceType: 'VENDOR_SERVICE',
        description: 'Themed silver or gold floral arrangements, memory lane photos & couple dais.',
        estimatedPrice: 36000,
        popular: true
      },
      {
        id: 'anniv-catering',
        name: 'Celebration Banquet Feast & Drinks',
        serviceType: 'VENDOR_SERVICE',
        description: 'Multi-course celebration banquet, hot and cold buffet spreads & drinks.',
        estimatedPrice: 52000,
        popular: true
      },
      {
        id: 'anniv-photo-video',
        name: 'Anniversary Photography & Video',
        serviceType: 'VENDOR_SERVICE',
        description: 'Couple portraits, multi-generational family photos & keepsake video reel.',
        estimatedPrice: 28000
      },
      {
        id: 'anniv-sound',
        name: 'Speech PA & First Dance Music',
        serviceType: 'VENDOR_SERVICE',
        description: 'Audio setup, toast microphones & first-dance music playback.',
        estimatedPrice: 20000
      },
      {
        id: 'anniv-venue',
        name: 'Banquet Hall & Dining Booking',
        serviceType: 'VENDOR_SERVICE',
        description: 'Private hotel banquet rooms, skyline dining or heritage garden estates.',
        estimatedPrice: 38000
      },
      {
        id: 'anniv-cake',
        name: 'Special Anniversary Tiered Cake',
        serviceType: 'VENDOR_SERVICE',
        description: 'Custom tiered celebration cake with edible gold/silver anniversary accents.',
        estimatedPrice: 15000
      }
    ]
  },
  {
    id: 'baby-shower',
    title: 'Baby Showers',
    subtitle: 'Welcoming New Life & Blessings',
    eventType: 'BABY_SHOWER',
    prismaEventType: 'OTHER',
    icon: Baby,
    image: 'https://images.unsplash.com/photo-1513151233558-d860c5398176?auto=format&fit=crop&w=1200&q=85',
    description: 'Whimsical baby shower celebrations with pastel beauty, fun games, and loving family blessings.',
    services: [
      {
        id: 'baby-planning',
        name: 'Baby Shower Planning & Games',
        serviceType: 'COORDINATION',
        description: 'Party schedule, shower games, gift-opening timeline & hosting. (Coordination only).',
        estimatedPrice: 18000,
        popular: true
      },
      {
        id: 'baby-decoration',
        name: 'Baby Shower Thematic Backdrop',
        serviceType: 'VENDOR_SERVICE',
        description: 'Photo wall backdrop, floral centerpieces & decorated mother-to-be seat.',
        estimatedPrice: 32000,
        popular: true
      },
      {
        id: 'baby-catering',
        name: 'Cake & Dessert Table Catering',
        serviceType: 'VENDOR_SERVICE',
        description: 'Designer baby shower cake, cupcakes, dessert sweet table & mocktail bar.',
        estimatedPrice: 38000,
        popular: true
      },
      {
        id: 'baby-photo',
        name: 'Maternity & Shower Photography',
        serviceType: 'VENDOR_SERVICE',
        description: 'Maternity glow portraits, family group pictures & candid game moments.',
        estimatedPrice: 20000
      },
      {
        id: 'baby-games',
        name: 'Interactive Shower Game Kits',
        serviceType: 'VENDOR_SERVICE',
        description: 'Printed baby trivia cards, prediction sheets, game kits & prize gift baskets.',
        estimatedPrice: 12000
      },
      {
        id: 'baby-balloon',
        name: 'Pastel Organic Balloon Arch',
        serviceType: 'VENDOR_SERVICE',
        description: 'Organic pastel balloon garlands, gender-reveal features & balloon arches.',
        estimatedPrice: 20000
      },
      {
        id: 'baby-venue',
        name: 'Tea Room or Garden Cafe Booking',
        serviceType: 'VENDOR_SERVICE',
        description: 'Boutique tea room, garden cafe or private hotel salon reservation.',
        estimatedPrice: 28000
      },
      {
        id: 'baby-tent-seating',
        name: 'Garden Canopy & Cushioned Seating',
        serviceType: 'VENDOR_SERVICE',
        description: 'Outdoor shade canopy tent, cushioned sofa for mother-to-be & chairs.',
        estimatedPrice: 24000
      }
    ]
  },
  {
    id: 'housewarming',
    title: 'Housewarming',
    subtitle: 'New Home Blessings & Welcoming',
    eventType: 'HOUSEWARMING',
    prismaEventType: 'OTHER',
    icon: Home,
    image: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=85',
    description: 'Celebrate your new home blessings, family gatherings, and fresh beginnings with refined hospitality and ambient decor.',
    services: [
      {
        id: 'hw-planning',
        name: 'Housewarming Program Planning',
        serviceType: 'COORDINATION',
        description: 'Welcoming program, house blessing timing & food station management. (Coordination only).',
        estimatedPrice: 20000,
        popular: true
      },
      {
        id: 'hw-decor',
        name: 'Home Floral Styling & Entrance Ribbons',
        serviceType: 'VENDOR_SERVICE',
        description: 'Welcome ribbon arch, indoor floral arrangements & compound styling.',
        estimatedPrice: 32000,
        popular: true
      },
      {
        id: 'hw-catering',
        name: 'Housewarming Buffet & Bunna Ceremony',
        serviceType: 'VENDOR_SERVICE',
        description: 'Traditional festive buffet (Tibs, Injera), finger foods & fresh Bunna ceremony.',
        estimatedPrice: 48000,
        popular: true
      },
      {
        id: 'hw-photo-video',
        name: 'Home Walkthrough Photos & Video',
        serviceType: 'VENDOR_SERVICE',
        description: 'Home walkthrough photography, family portraits & guest celebration video.',
        estimatedPrice: 25000
      },
      {
        id: 'hw-sound',
        name: 'Compact Sound System & Music',
        serviceType: 'VENDOR_SERVICE',
        description: 'Compact sound system, wireless mic for blessings & background music.',
        estimatedPrice: 18000
      },
      {
        id: 'hw-tent-seating',
        name: 'Compound Overflow Tents & Chairs',
        serviceType: 'VENDOR_SERVICE',
        description: 'Canopy tents, dining tables & chairs for compound or garden guest overflow.',
        estimatedPrice: 26000
      },
      {
        id: 'hw-transportation',
        name: 'Guest Shuttles & Parking Management',
        serviceType: 'VENDOR_SERVICE',
        description: 'Neighborhood parking marshaling & guest shuttles from main street.',
        estimatedPrice: 22000
      },
      {
        id: 'hw-cake',
        name: 'New Home Celebration Cake',
        serviceType: 'VENDOR_SERVICE',
        description: 'Custom celebration cake decorated with key and new home motifs.',
        estimatedPrice: 12000
      }
    ]
  },
  {
    id: 'holiday-seasonal',
    title: 'Holiday and Seasonal Celebrations',
    subtitle: 'Festive Traditions & Year-End Galas',
    eventType: 'HOLIDAY_SEASONAL',
    prismaEventType: 'OTHER',
    icon: CalendarDays,
    image: 'https://images.unsplash.com/photo-1543258103-a62bd961387e?auto=format&fit=crop&w=1200&q=85',
    description: 'Holiday and seasonal celebrations with joyous decor, festive dining, and cultural music.',
    services: [
      {
        id: 'hol-planning',
        name: 'Holiday Event Planning & Flow',
        serviceType: 'COORDINATION',
        description: 'Holiday program schedule, cultural ceremony flow & entertainment. (Coordination only).',
        estimatedPrice: 25000,
        popular: true
      },
      {
        id: 'hol-decor',
        name: 'Festive Cultural Decoration',
        serviceType: 'VENDOR_SERVICE',
        description: 'Seasonal cultural decor (Meskel, Enkutatash, Ganna, Eid), florals & festive lighting.',
        estimatedPrice: 40000,
        popular: true
      },
      {
        id: 'hol-catering',
        name: 'Traditional Holiday Banquet Feast',
        serviceType: 'VENDOR_SERVICE',
        description: 'Traditional holiday feast buffet, roasted meats or fasting dishes & holiday breads.',
        estimatedPrice: 60000,
        popular: true
      },
      {
        id: 'hol-photo-video',
        name: 'Holiday Photography & Video Reel',
        serviceType: 'VENDOR_SERVICE',
        description: 'Photo capture of cultural rituals, family gatherings & celebration video reel.',
        estimatedPrice: 28000
      },
      {
        id: 'hol-sound',
        name: 'Holiday Sound System & Music',
        serviceType: 'VENDOR_SERVICE',
        description: 'Holiday sound system, blessing microphones & acoustic music or DJ sets.',
        estimatedPrice: 24000
      },
      {
        id: 'hol-stage-seating',
        name: 'Raised Stage & Guest Seating',
        serviceType: 'VENDOR_SERVICE',
        description: 'Raised performance stage, dining tables & community guest seating.',
        estimatedPrice: 35000
      },
      {
        id: 'hol-venue',
        name: 'Hall or Garden Venue Arrangement',
        serviceType: 'VENDOR_SERVICE',
        description: 'Community banquet halls or resort garden grounds with required permits.',
        estimatedPrice: 38000
      }
    ]
  }
];

// Helper functions for easy lookup
export function getCategoryById(id) {
  return EVENT_CATEGORIES.find((cat) => cat.id === id || cat.eventType.toLowerCase() === id?.toLowerCase());
}

export function getCategoryByEventType(eventType) {
  return EVENT_CATEGORIES.find((cat) => cat.eventType === eventType);
}

export function getAllCategories() {
  return EVENT_CATEGORIES;
}

export function getServicesForCategory(categoryIdOrEventType) {
  const category = EVENT_CATEGORIES.find(
    (c) => c.id === categoryIdOrEventType || c.eventType === categoryIdOrEventType
  );
  return category ? category.services : [];
}

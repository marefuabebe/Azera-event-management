import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Phone, Mail, Clock, CheckCircle2, ArrowRight } from 'lucide-react';
import BrandMark from './BrandMark';

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
      <path d="M14 9h3V6h-3c-1.7 0-3 1.4-3 3v2H8v3h3v7h3v-7h3l1-3h-4V9c0-.6.4-1 1-1z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="3.6" />
      <circle cx="17.2" cy="6.8" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

function TelegramIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
      <path d="M20.6 4.4 3.8 10.8c-1.1.4-1.1 1.1-.2 1.4l4.3 1.3 10.4-6.5c.5-.3.9-.1.6.2l-8.4 7.6-.3 4.3c.4 0 .6-.2.8-.4l2-1.9 4.2 3.1c.8.4 1.3.2 1.5-.7l2.7-12.7c.3-1.2-.4-1.8-1.8-1.3z" />
    </svg>
  );
}

function YouTubeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
      <path d="M22 8.2a2.8 2.8 0 0 0-2-2C18.2 6 12 6 12 6s-6.2 0-8 .2a2.8 2.8 0 0 0-2 2A29 29 0 0 0 1.8 12 29 29 0 0 0 2 15.8a2.8 2.8 0 0 0 2 2c1.8.2 8 .2 8 .2s6.2 0 8-.2a2.8 2.8 0 0 0 2-2A29 29 0 0 0 22.2 12 29 29 0 0 0 22 8.2zM10 15.1V8.9l5.2 3.1L10 15.1z" />
    </svg>
  );
}

export default function Footer() {
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const [emailError, setEmailError] = useState('');

  const handleSubscribe = (e) => {
    e.preventDefault();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setEmailError('Please enter a valid email address');
      return;
    }
    setEmailError('');
    setSubscribed(true);
    setTimeout(() => setSubscribed(false), 5000);
    setEmail('');
  };

  const socials = [
    { name: 'Facebook', icon: <FacebookIcon />, href: '#' },
    { name: 'Instagram', icon: <InstagramIcon />, href: '#' },
    { name: 'Telegram', icon: <TelegramIcon />, href: '#' },
    { name: 'YouTube', icon: <YouTubeIcon />, href: '#' }
  ];

  const footerLinks = {
    quick: [
      { label: 'Home', path: '/' },
      { label: 'Services', path: '/services' },
      { label: 'Packages', path: '/packages' },
      { label: 'Our Events', path: '/gallery' }
    ],
    company: [
      { label: 'About Us', path: '/about' },
      { label: 'How It Works', path: '/how-it-works' },
      { label: 'Contact', path: '/contact' },
      { label: 'Employee Portal', path: '/company/login', isEmployee: true }
    ],
    services: [
      { label: 'Wedding Planning', path: '/services' },
      { label: 'Birthday Parties', path: '/services' },
      { label: 'Shimglina Ceremony', path: '/services' },
      { label: 'Funeral Support', path: '/services' },
      { label: 'Catering & Decor', path: '/services' }
    ]
  };

  return (
    <footer className="bg-[#1C1816] border-t border-[#2D2724] text-[#A69C95]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8 lg:gap-8 pt-14 pb-12 border-b border-[#2D2724]">
          {/* Col 1: Brand & Overview */}
          <div className="lg:col-span-1 space-y-5">
            <Link to="/" className="flex items-center gap-2.5" aria-label="Azera home">
              <BrandMark size="lg" />
              <div className="flex flex-col leading-none">
                <span className="font-serif text-2xl font-normal tracking-tight text-[#FFFDFC]">Azera</span>
                <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#C85F58] mt-1">Events & Celebrations</span>
              </div>
            </Link>
            <p className="text-xs text-[#A69C95] leading-relaxed max-w-xs">
              Premier event planning in Addis Ababa for bespoke weddings, traditional Shimglina, milestone birthdays, and prestigious corporate galas.
            </p>
            <div className="flex items-center gap-2.5 pt-1">
              {socials.map((s) => (
                <a
                  key={s.name}
                  href={s.href}
                  aria-label={s.name}
                  className="w-8 h-8 rounded-lg border border-[#2D2724] bg-[#241F1C] text-[#A69C95] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C85F58] hover:bg-[#C85F58] hover:text-white flex items-center justify-center"
                >
                  {s.icon}
                </a>
              ))}
            </div>
          </div>

          {/* Col 2: Quick Links */}
          <div>
            <h4 className="text-xs font-bold text-[#FFFDFC] mb-4 tracking-[0.16em] uppercase">Quick links</h4>
            <ul className="space-y-2.5 text-xs text-[#A69C95]">
              {footerLinks.quick.map((link) => (
                <li key={link.label}>
                  <Link
                    to={link.path}
                    className="hover:text-[#E8B5A6] transition-colors duration-200 flex items-center gap-1.5 group"
                  >
                    <span>{link.label}</span>
                    <ArrowRight className="w-3 h-3 text-[#5D544F] group-hover:text-[#E8B5A6] group-hover:translate-x-0.5 transition-all duration-200" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Col 3: Company (including Employee Portal) */}
          <div>
            <h4 className="text-xs font-bold text-[#FFFDFC] mb-4 tracking-[0.16em] uppercase">Company</h4>
            <ul className="space-y-2.5 text-xs text-[#A69C95]">
              {footerLinks.company.map((link) => (
                <li key={link.label}>
                  <Link
                    to={link.path}
                    className={`transition-colors duration-200 flex items-center gap-1.5 group ${
                      link.isEmployee
                        ? 'text-[#C85F58] hover:text-[#E8B5A6] font-semibold'
                        : 'hover:text-[#E8B5A6]'
                    }`}
                  >
                    <span>{link.label}</span>
                    <ArrowRight className={`w-3 h-3 transition-all duration-200 group-hover:translate-x-0.5 ${
                      link.isEmployee ? 'text-[#C85F58] group-hover:text-[#E8B5A6]' : 'text-[#5D544F] group-hover:text-[#E8B5A6]'
                    }`} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Col 4: Services */}
          <div>
            <h4 className="text-xs font-bold text-[#FFFDFC] mb-4 tracking-[0.16em] uppercase">Services</h4>
            <ul className="space-y-2.5 text-xs text-[#A69C95]">
              {footerLinks.services.map((link) => (
                <li key={link.label}>
                  <Link
                    to={link.path}
                    className="hover:text-[#E8B5A6] transition-colors duration-200 flex items-center gap-1.5 group"
                  >
                    <span>{link.label}</span>
                    <ArrowRight className="w-3 h-3 text-[#5D544F] group-hover:text-[#E8B5A6] group-hover:translate-x-0.5 transition-all duration-200" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Col 5: Contact */}
          <div>
            <h4 className="text-xs font-bold text-[#FFFDFC] mb-4 tracking-[0.16em] uppercase">Contact</h4>
            <ul className="space-y-3 text-xs text-[#A69C95]">
              <li className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#C85F58] shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-relaxed">Bole, Addis Ababa, Ethiopia</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#C85F58] shrink-0" aria-hidden="true" />
                <a href="tel:+251911123456" className="hover:text-[#E8B5A6] transition-colors">+251 911 123 456</a>
              </li>
              <li className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#C85F58] shrink-0" aria-hidden="true" />
                <a href="mailto:info@azera.com" className="hover:text-[#E8B5A6] transition-colors">info@azera.com</a>
              </li>
              <li className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-[#C85F58] shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-relaxed">Mon–Sat, 8:00 AM – 6:00 PM</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="py-10 border-b border-[#2D2724]">
          <h4 className="text-xs font-bold text-[#FFFDFC] mb-4 tracking-[0.16em] uppercase">Newsletter</h4>
          {subscribed ? (
            <div className="p-4 bg-emerald-50/10 border border-emerald-500/20 rounded-xl text-emerald-400 text-sm flex items-center gap-3 max-w-md">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" aria-hidden="true" />
              <span>You are subscribed. Thank you!</span>
            </div>
          ) : (
            <form onSubmit={handleSubscribe} className="flex flex-col sm:flex-row gap-3 max-w-md" noValidate>
              <label htmlFor="footer-email" className="sr-only">Email address</label>
              <input
                id="footer-email"
                type="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailError('');
                }}
                placeholder="Your email address"
                className="flex-1 h-12 px-4 text-sm rounded-lg border border-[#3A332F] focus:border-[#C85F58] focus:ring-2 focus:ring-[#C85F58]/20 outline-none bg-[#241F1C] text-[#FFFDFC] placeholder:text-[#756B65] transition-colors duration-200"
                aria-describedby={emailError ? 'email-error' : undefined}
              />
              <button
                type="submit"
                className="h-12 px-6 rounded-lg bg-[#C85F58] hover:bg-[#B8524B] text-white text-sm font-semibold cursor-pointer transition-colors duration-200 whitespace-nowrap shadow-sm"
              >
                Subscribe
              </button>
              {emailError && (
                <p id="email-error" className="text-red-400 text-sm mt-1" role="alert">{emailError}</p>
              )}
            </form>
          )}
          <p className="text-xs text-[#756B65] mt-3 max-w-md">
            Seasonal design collections and planning inspirations. No spam. Unsubscribe anytime.
          </p>
        </div>

        <div className="pt-8 pb-8 flex flex-col sm:flex-row items-center justify-between text-xs text-[#756B65] gap-4">
          <p>© {new Date().getFullYear()} Azera. All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <Link to="/about" className="hover:text-[#E8B5A6] transition-colors">Privacy Policy</Link>
            <Link to="/about" className="hover:text-[#E8B5A6] transition-colors">Terms of Service</Link>
            <Link to="/about" className="hover:text-[#E8B5A6] transition-colors">Cancellation</Link>
            <Link to="/company/login" className="font-medium text-[#A69C95] hover:text-[#C85F58] transition-colors">Employee Portal →</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
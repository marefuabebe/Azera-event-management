import React, { useState } from 'react';
import SectionBadge from '../components/common/SectionBadge';
import { MapPin, Phone, Mail, Clock, Send, CheckCircle2 } from 'lucide-react';

export default function ContactPage() {
  const [form, setForm] = useState({ name: '', email: '', phone: '', message: '', eventType: 'WEDDING' });
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    setSubmitted(true);
  };

  return (
    <main className="min-h-screen bg-[#F7F2EC] text-[#211D1B] py-14 sm:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-14 sm:mb-16">
          <SectionBadge className="mb-4">Get In Touch</SectionBadge>
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-[44px] font-normal tracking-tight text-[#211D1B] leading-tight">
            Let&apos;s Start Planning <br />
            <span className="italic text-[#C85F58]">Your Next Event</span>
          </h1>
          <p className="mt-3.5 text-sm sm:text-base leading-relaxed text-[#756B65]">
            Have questions or want to discuss custom scopes? Visit our Addis Ababa studio or send us an inquiry.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Contact Details Card */}
          <div className="lg:col-span-5 bg-[#FFFDFC] rounded-[24px] p-8 border border-[#E8DDD3] shadow-[0_10px_25px_rgba(33,29,27,0.04)] space-y-6">
            <div>
              <h3 className="font-serif text-2xl font-normal text-[#211D1B]">Our Office Studio</h3>
              <p className="mt-2 text-xs sm:text-[13px] text-[#756B65] leading-relaxed">
                We welcome clients for in-person consultations by appointment. Enjoy traditional Ethiopian coffee while discussing your vision with our planning team.
              </p>
            </div>

            <ul className="space-y-5 text-xs sm:text-[13px] text-[#211D1B]">
              <li className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-[#FCECE8] text-[#C85F58] flex items-center justify-center shrink-0 border border-[#E8B5A6]/40">
                  <MapPin className="w-5 h-5" strokeWidth={1.8} />
                </div>
                <div>
                  <span className="font-semibold block text-[#211D1B]">Headquarters</span>
                  <span className="text-[#756B65]">Bole Subcity, Morning Star Mall 4th Floor, Addis Ababa, Ethiopia</span>
                </div>
              </li>

              <li className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-[#FCECE8] text-[#C85F58] flex items-center justify-center shrink-0 border border-[#E8B5A6]/40">
                  <Phone className="w-5 h-5" strokeWidth={1.8} />
                </div>
                <div>
                  <span className="font-semibold block text-[#211D1B]">Phone &amp; Telegram</span>
                  <a href="tel:+251911123456" className="text-[#C85F58] font-semibold hover:underline">
                    +251 911 123 456 / +251 911 234 567
                  </a>
                </div>
              </li>

              <li className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-[#FCECE8] text-[#C85F58] flex items-center justify-center shrink-0 border border-[#E8B5A6]/40">
                  <Mail className="w-5 h-5" strokeWidth={1.8} />
                </div>
                <div>
                  <span className="font-semibold block text-[#211D1B]">Direct Email</span>
                  <a href="mailto:info@azera.com" className="text-[#C85F58] font-semibold hover:underline">
                    info@azera.com
                  </a>
                </div>
              </li>

              <li className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-[#FCECE8] text-[#C85F58] flex items-center justify-center shrink-0 border border-[#E8B5A6]/40">
                  <Clock className="w-5 h-5" strokeWidth={1.8} />
                </div>
                <div>
                  <span className="font-semibold block text-[#211D1B]">Consultation Hours</span>
                  <span className="text-[#756B65]">Monday – Friday: 8:30 AM – 6:00 PM<br />Saturday: 9:00 AM – 3:00 PM</span>
                </div>
              </li>
            </ul>
          </div>

          {/* Contact Inquiry Form */}
          <div className="lg:col-span-7 bg-[#FFFDFC] rounded-[24px] p-8 border border-[#E8DDD3] shadow-[0_12px_28px_rgba(33,29,27,0.05)]">
            {submitted ? (
              <div className="text-center py-12 space-y-4">
                <div className="w-14 h-14 rounded-full bg-[#FCECE8] text-[#C85F58] flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h4 className="font-serif text-2xl font-normal text-[#211D1B]">Inquiry Received</h4>
                <p className="text-xs sm:text-sm text-[#756B65] max-w-sm mx-auto leading-relaxed">
                  Thank you, {form.name}. An Azera event director will review your brief and contact you within 24 hours.
                </p>
                <button
                  type="button"
                  onClick={() => setSubmitted(false)}
                  className="mt-4 px-7 py-3 rounded-full border border-[#E8DDD3] bg-[#FFFDFC] text-xs font-semibold text-[#211D1B] hover:border-[#C85F58] hover:text-[#C85F58] transition cursor-pointer"
                >
                  Send Another Inquiry
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
                <h3 className="font-serif text-2xl font-normal text-[#211D1B] mb-2">Send Us an Inquiry</h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#211D1B] mb-1.5">Your Full Name</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Almaz Ayana"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-[#E8DDD3] bg-white text-[#211D1B] focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden transition"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#211D1B] mb-1.5">Email Address</label>
                    <input
                      type="email"
                      required
                      placeholder="almaz@example.com"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-[#E8DDD3] bg-white text-[#211D1B] focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden transition"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#211D1B] mb-1.5">Phone Number</label>
                    <input
                      type="tel"
                      required
                      placeholder="+251 9..."
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-[#E8DDD3] bg-white text-[#211D1B] focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden transition"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#211D1B] mb-1.5">Interested Event Type</label>
                    <select
                      value={form.eventType}
                      onChange={(e) => setForm({ ...form, eventType: e.target.value })}
                      className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-[#E8DDD3] bg-white text-[#211D1B] focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden"
                    >
                      <option value="WEDDING">Wedding Celebration</option>
                      <option value="SHIMGLINA">Shimglina Ceremony</option>
                      <option value="BIRTHDAY">Birthday Milestone</option>
                      <option value="CORPORATE">Corporate Gala / Summit</option>
                      <option value="FUNERAL_SUPPORT">Funeral Support</option>
                      <option value="OTHER">Other Custom Celebration</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#211D1B] mb-1.5">Your Message or Event Vision</label>
                  <textarea
                    rows="4"
                    required
                    placeholder="Tell us about your event expectations, desired date, guest count, and venue..."
                    value={form.message}
                    onChange={(e) => setForm({ ...form, message: e.target.value })}
                    className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-[#E8DDD3] bg-white text-[#211D1B] focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden transition"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-full bg-[#C85F58] hover:bg-[#B8524B] text-white font-semibold text-xs sm:text-sm shadow-sm hover:shadow-md transition-all duration-200 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  <span>Send Inquiry to Azera</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

import React, { useState, useEffect } from 'react';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import {
  Settings,
  Building,
  DollarSign,
  Clock,
  Phone,
  Mail,
  MapPin,
  Save,
  ShieldCheck,
  RefreshCw,
  Server,
  Lock,
  FileCheck,
  Info,
  CalendarCheck
} from 'lucide-react';

export default function AdminCompanySettingsPage() {
  const { toast } = useToast();

  const [settings, setSettings] = useState({
    companyName: 'Azera Events & Celebrations',
    defaultCurrency: 'ETB',
    initialPaymentPercent: 50.0,
    finalPaymentPercent: 50.0,
    standardLeadTimeDays: 14,
    contactEmail: 'contact@azeraevents.com',
    contactPhone: '+251 911 234 567',
    officeAddress: 'Bole Medhanialem, Addis Ababa, Ethiopia'
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const res = await api.getAdminSettings();
      if (res?.data) {
        setSettings(res.data);
      }
    } catch (err) {
      console.error('Error fetching settings:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      await api.updateAdminSettings({
        companyName: settings.companyName,
        defaultCurrency: settings.defaultCurrency,
        initialPaymentPercent: Number(settings.initialPaymentPercent),
        finalPaymentPercent: Number(settings.finalPaymentPercent),
        standardLeadTimeDays: Number(settings.standardLeadTimeDays),
        contactEmail: settings.contactEmail,
        contactPhone: settings.contactPhone,
        officeAddress: settings.officeAddress
      });
      toast.success('Company policies and settings saved successfully.');
    } catch (err) {
      toast.error(err.message || 'Failed to update company settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 animate-fade-in text-slate-800">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Company Settings
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure system-wide commercial rules, deposit ratios, standard lead times, and official contacts.
          </p>
        </div>
      </div>

      {/* Main Responsive 2-Column Grid to Eliminate Empty Dead Space */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Editable Configuration Form */}
        <div className="lg:col-span-7 xl:col-span-8 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs">
          {loading ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#F20047] mb-2" />
              Loading settings...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* General Identity */}
              <div className="space-y-3 pb-6 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-slate-100 text-slate-700">
                    <Building className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                    Corporate Identity
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Corporate Name</label>
                    <input
                      type="text"
                      required
                      value={settings.companyName}
                      onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Operating Currency</label>
                    <input
                      type="text"
                      disabled
                      value={settings.defaultCurrency}
                      className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-500 cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              {/* Commercial Policy */}
              <div className="space-y-3 pb-6 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                    <DollarSign className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                    Commercial & Payment Ratios
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Initial Deposit (%)</label>
                    <input
                      type="number"
                      min="10"
                      max="90"
                      required
                      value={settings.initialPaymentPercent}
                      onChange={(e) => setSettings({ ...settings, initialPaymentPercent: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Final Settlement (%)</label>
                    <input
                      type="number"
                      min="10"
                      max="90"
                      required
                      value={settings.finalPaymentPercent}
                      onChange={(e) => setSettings({ ...settings, finalPaymentPercent: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Lead Time (Days)</label>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      required
                      value={settings.standardLeadTimeDays}
                      onChange={(e) => setSettings({ ...settings, standardLeadTimeDays: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* Official Communications */}
              <div className="space-y-3 pb-6 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-blue-50 text-blue-700">
                    <Phone className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                    Official Company Contacts
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Public Inquiries Email</label>
                    <input
                      type="email"
                      required
                      value={settings.contactEmail}
                      onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Primary Hotline</label>
                    <input
                      type="text"
                      required
                      value={settings.contactPhone}
                      onChange={(e) => setSettings({ ...settings, contactPhone: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Physical Office Address</label>
                    <input
                      type="text"
                      required
                      value={settings.officeAddress}
                      onChange={(e) => setSettings({ ...settings, officeAddress: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* Save Button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Modifications take effect company-wide and are permanently logged.</span>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving Changes...' : 'Save Company Settings'}</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right Column: Corporate Governance & Operational Context */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-5">
          {/* Card 1: Executive Governance & Commercial Rules */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <div className="p-1.5 rounded-lg bg-rose-50 text-[#F20047]">
                <FileCheck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                  Governance & Compliance Rules
                </h3>
                <p className="text-[10px] text-slate-400">Company policy standards enforced by the platform</p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                  <CalendarCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Booking Confirmation Threshold</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  Bookings transition to <strong>CONFIRMED</strong> automatically once the initial deposit ({settings.initialPaymentPercent}%) is verified by Finance.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                  <span>Standard Lead Time Policy</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  Celebrations must be requested at least {settings.standardLeadTimeDays} days prior to the preferred event date for coordinator scheduling.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Currency Immutability</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  All accounting ledgers and quotes are strictly anchored in Ethiopian Birr ({settings.defaultCurrency}) to preserve audit fidelity.
                </p>
              </div>
            </div>
          </div>

          {/* Card 2: Platform Architecture & System Health */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                <Server className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                  Operating Environment
                </h3>
                <p className="text-[10px] text-slate-400">Azera enterprise architecture status</p>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Platform Version</span>
                <span className="font-mono font-bold text-slate-900">v1.2 Production (SRS Compliant)</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Database Engine</span>
                <span className="font-bold text-emerald-700 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>MySQL 8.0 • Connected</span>
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-50">
                <span className="text-slate-500">Active Timezone</span>
                <span className="font-mono text-slate-700">Africa/Addis_Ababa (EAT • UTC+3)</span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-slate-500">Security Architecture</span>
                <span className="font-bold text-slate-800">RBAC Role Segregation</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}


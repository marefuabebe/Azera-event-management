import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Calendar,
  MapPin,
  Users,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Clock,
  Package,
  Check,
  CheckSquare,
  Square,
  Calculator,
  Info,
  ArrowRight
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { isCustomerEmailUnverified, UNVERIFIED_ACTION_MESSAGE } from '../../utils/emailVerification';
import {
  savePendingBooking,
  getPendingBooking,
  clearPendingBooking,
  hasPendingBooking
} from '../../utils/pendingBookingStorage';
import {
  EVENT_CATEGORIES,
  getCategoryByEventType,
  getServicesForCategory,
  getCategoryById
} from '../../data/eventCategoriesData';

const DEFAULT_EMPTY_SERVICES = [];

export default function BookingModal({
  isOpen,
  onClose,
  preselectedPackage = null,
  initialCategory = null,
  initialSelectedServices = DEFAULT_EMPTY_SERVICES,
  initialCustomizeMode = false
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const wasOpenRef = useRef(false);

  // Determine initial eventType from props
  const resolvedInitialEventType = useMemo(() => {
    if (preselectedPackage?.eventType) return preselectedPackage.eventType;
    if (initialCategory) {
      const match = getCategoryById(initialCategory) || getCategoryByEventType(initialCategory);
      if (match) return match.eventType;
    }
    return 'WEDDING';
  }, [preselectedPackage, initialCategory]);

  const [formData, setFormData] = useState({
    eventType: resolvedInitialEventType,
    title: preselectedPackage ? `${preselectedPackage.title} Celebration` : '',
    preferredDate: '',
    startTime: '10:00',
    endTime: '20:00',
    isFullDay: false,
    guestCount: '200',
    budgetEstimate: preselectedPackage?.priceNumeric?.toString() || '150000',
    locationName: 'Skylight Hotel, Addis Ababa',
    locationAddress: '',
    city: 'Addis Ababa',
    theme: '',
    specialRequirements: '',
    selectedServiceIds: Array.isArray(initialSelectedServices) ? initialSelectedServices : []
  });

  const [loading, setLoading] = useState(false);
  const [successResult, setSuccessResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [showPackageAddons, setShowPackageAddons] = useState(initialCustomizeMode);
  const [removedPackageServiceIds, setRemovedPackageServiceIds] = useState([]);
  const [addedServiceIds, setAddedServiceIds] = useState([]);
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  const [activePackage, setActivePackage] = useState(preselectedPackage || null);

  // Sync state or restore draft only ONCE when modal transitions from closed to open
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      const pending = getPendingBooking();
      const currentPkg = preselectedPackage || pending?.selectedPackage || null;
      setActivePackage(currentPkg);

      if (pending && !preselectedPackage && (!initialSelectedServices || initialSelectedServices.length === 0)) {
        // Restoring completely from saved draft
        setRestoredFromDraft(true);
        setShowPackageAddons(pending.isCustomizeMode || false);
        setRemovedPackageServiceIds(pending.removedPackageServiceIds || []);
        setAddedServiceIds(pending.addedServiceIds || []);

        setFormData({
          eventType: pending.eventType || 'WEDDING',
          title: pending.title || (currentPkg ? `${currentPkg.title || currentPkg.name} Celebration` : ''),
          preferredDate: pending.preferredDate || '',
          startTime: pending.startTime || '10:00',
          endTime: pending.endTime || '20:00',
          isFullDay: Boolean(pending.isFullDay),
          guestCount: pending.guestCount ? pending.guestCount.toString() : '200',
          budgetEstimate: pending.budgetEstimate || currentPkg?.priceNumeric?.toString() || '150000',
          locationName: pending.locationName || 'Skylight Hotel, Addis Ababa',
          locationAddress: pending.locationAddress || '',
          city: pending.city || 'Addis Ababa',
          theme: pending.theme || '',
          specialRequirements: pending.specialRequirements || '',
          selectedServiceIds: Array.isArray(pending.selectedServiceIds) ? pending.selectedServiceIds : []
        });
      } else {
        // Normal props initialization with draft preservation fallback
        const evType = currentPkg?.eventType ||
          (initialCategory ? (getCategoryById(initialCategory)?.eventType || initialCategory) : (pending?.eventType || 'WEDDING'));

        setShowPackageAddons(initialCustomizeMode || pending?.isCustomizeMode || false);
        setRemovedPackageServiceIds(pending?.removedPackageServiceIds || []);
        setAddedServiceIds(pending?.addedServiceIds || []);

        if (pending && (pending.packageId || (pending.selectedServiceIds && pending.selectedServiceIds.length > 0))) {
          setRestoredFromDraft(true);
        } else {
          setRestoredFromDraft(false);
        }

        setFormData({
          eventType: evType,
          title: currentPkg ? `${currentPkg.title || currentPkg.name} Celebration` : '',
          preferredDate: pending?.preferredDate || '',
          startTime: pending?.startTime || '10:00',
          endTime: pending?.endTime || '20:00',
          isFullDay: pending?.isFullDay !== undefined ? pending.isFullDay : false,
          guestCount: pending?.guestCount ? pending.guestCount.toString() : '200',
          budgetEstimate: currentPkg?.priceNumeric?.toString() || pending?.budgetEstimate || '150000',
          locationName: pending?.locationName || 'Skylight Hotel, Addis Ababa',
          locationAddress: pending?.locationAddress || '',
          city: pending?.city || 'Addis Ababa',
          theme: pending?.theme || '',
          specialRequirements: pending?.specialRequirements || '',
          selectedServiceIds: Array.isArray(initialSelectedServices) && initialSelectedServices.length > 0
            ? [...initialSelectedServices]
            : (Array.isArray(pending?.selectedServiceIds) ? [...pending.selectedServiceIds] : [])
        });
      }
    } else if (!isOpen) {
      wasOpenRef.current = false;
    }
  }, [isOpen, preselectedPackage, initialCategory, initialCustomizeMode]);

  // Current category config
  const currentCategory = useMemo(() => {
    return getCategoryByEventType(formData.eventType) || EVENT_CATEGORIES[0];
  }, [formData.eventType]);

  // Available services for currently chosen event category
  const categoryServices = useMemo(() => {
    return currentCategory?.services || [];
  }, [currentCategory]);

  // Package baseline deliverables (SRS Recommendation A)
  const packageBaselineItems = useMemo(() => {
    if (!activePackage) return [];
    const defaultIds = (activePackage.items || []).map((it) => it.serviceId);
    return categoryServices.filter((s) => defaultIds.includes(s.id));
  }, [activePackage, categoryServices]);

  // Package available add-ons
  const packageAvailableAddons = useMemo(() => {
    if (!activePackage) return [];
    const defaultIds = (activePackage.items || []).map((it) => it.serviceId);
    return categoryServices.filter((s) => !defaultIds.includes(s.id));
  }, [activePackage, categoryServices]);

  // Financial calculations for Package Delta (SRS Recommendation A)
  const basePackagePrice = activePackage ? Number(activePackage.priceNumeric || 0) : 0;

  const removedCreditEstimate = useMemo(() => {
    return categoryServices
      .filter((s) => removedPackageServiceIds.includes(s.id))
      .reduce((sum, s) => sum + (s.estimatedPrice || 0), 0);
  }, [categoryServices, removedPackageServiceIds]);

  const addedCostEstimate = useMemo(() => {
    return categoryServices
      .filter((s) => addedServiceIds.includes(s.id))
      .reduce((sum, s) => sum + (s.estimatedPrice || 0), 0);
  }, [categoryServices, addedServiceIds]);

  const calculatedPackageTotal = useMemo(() => {
    if (!activePackage) return 0;
    return Math.max(0, basePackagePrice - removedCreditEstimate + addedCostEstimate);
  }, [activePackage, basePackagePrice, removedCreditEstimate, addedCostEstimate]);

  // Calculate sum of selected services (for Path B a-la-carte)
  const selectedServicesTotal = useMemo(() => {
    return categoryServices
      .filter((s) => formData.selectedServiceIds.includes(s.id))
      .reduce((sum, s) => sum + (s.estimatedPrice || 0), 0);
  }, [categoryServices, formData.selectedServiceIds]);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (name === 'eventType') {
      setFormData((prev) => ({
        ...prev,
        eventType: value,
        selectedServiceIds: []
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        [name]: type === 'checkbox' ? checked : value
      }));
    }
  };

  const handleToggleBaselineService = (serviceId) => {
    setRemovedPackageServiceIds((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId]
    );
  };

  const handleToggleAddonService = (serviceId) => {
    setAddedServiceIds((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId]
    );
  };

  const handleToggleService = (serviceId) => {
    setFormData((prev) => {
      const exists = prev.selectedServiceIds.includes(serviceId);
      const updated = exists
        ? prev.selectedServiceIds.filter((id) => id !== serviceId)
        : [...prev.selectedServiceIds, serviceId];
      return {
        ...prev,
        selectedServiceIds: updated
      };
    });
  };

  const handleSelectAllServices = () => {
    const allIds = categoryServices.map((s) => s.id);
    setFormData((prev) => ({
      ...prev,
      selectedServiceIds: allIds
    }));
  };

  const handleClearAllServices = () => {
    setFormData((prev) => ({
      ...prev,
      selectedServiceIds: []
    }));
  };

  const handleApplyCalculatedBudget = () => {
    if (activePackage) {
      setFormData((prev) => ({
        ...prev,
        budgetEstimate: calculatedPackageTotal.toString()
      }));
    } else if (selectedServicesTotal > 0) {
      setFormData((prev) => ({
        ...prev,
        budgetEstimate: selectedServicesTotal.toString()
      }));
    }
  };

  const handleSaveAndRedirectToAuth = () => {
    savePendingBooking({
      ...formData,
      packageId: activePackage?.id || null,
      selectedPackage: activePackage || null,
      removedPackageServiceIds,
      addedServiceIds,
      isCustomizeMode: showPackageAddons,
      returnUrl: window.location.pathname
    });
    onClose();
    window.dispatchEvent(new CustomEvent('azera:open-login'));
  };

  const handleSaveAndRedirectToVerification = () => {
    savePendingBooking({
      ...formData,
      packageId: activePackage?.id || null,
      selectedPackage: activePackage || null,
      removedPackageServiceIds,
      addedServiceIds,
      isCustomizeMode: showPackageAddons,
      returnUrl: window.location.pathname
    });
    onClose();
    navigate('/verify-email?redirect=booking');
  };

  const handleDiscardDraft = () => {
    clearPendingBooking();
    setRestoredFromDraft(false);
    setRemovedPackageServiceIds([]);
    setAddedServiceIds([]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');

    try {
      // 1. Enforce authentication: Unauthenticated guests are redirected with choices preserved
      if (!user) {
        handleSaveAndRedirectToAuth();
        return;
      }

      // 2. Enforce email verification: Unverified customers are redirected with choices preserved
      if (isCustomerEmailUnverified(user)) {
        handleSaveAndRedirectToVerification();
        return;
      }

      // 3. Build ISO timestamps for preferred date and times
      const dateStr = formData.preferredDate;
      if (!dateStr) {
        throw new Error('Please select your preferred celebration date.');
      }

      const startDateTime = formData.isFullDay
        ? new Date(`${dateStr}T08:00:00`).toISOString()
        : new Date(`${dateStr}T${formData.startTime || '09:00'}:00`).toISOString();
      const endDateTime = formData.isFullDay
        ? new Date(`${dateStr}T23:00:00`).toISOString()
        : new Date(`${dateStr}T${formData.endTime || '18:00'}:00`).toISOString();

      let servicesSummaryText = '';
      let finalServiceIds = [];

      if (activePackage) {
        // Path A: Baseline package + Identifiable Removals & Additions (SRS Recommendation A)
        const removedObjects = categoryServices.filter((s) =>
          removedPackageServiceIds.includes(s.id)
        );
        const addedObjects = categoryServices.filter((s) =>
          addedServiceIds.includes(s.id)
        );
        const retainedObjects = packageBaselineItems.filter((s) =>
          !removedPackageServiceIds.includes(s.id)
        );

        finalServiceIds = [
          ...retainedObjects.map((s) => s.id),
          ...addedObjects.map((s) => s.id)
        ];

        servicesSummaryText = `\n\n[BOOKING PATH A: CURATED PACKAGE SELECTION]\n` +
          `• Selected Base Package: ${activePackage.title || activePackage.name}\n` +
          `• Baseline Investment: ${basePackagePrice.toLocaleString()} ETB\n` +
          `• Capacity Scope: ${activePackage.capacityText || 'Standard'}\n` +
          `• Standard Deliverables: ${(activePackage.inclusions || []).join('; ')}\n`;

        if (removedObjects.length > 0 || addedObjects.length > 0) {
          servicesSummaryText += `\n[PACKAGE CUSTOM CHANGES (IDENTIFIABLE DELTAS)]:\n`;
          if (removedObjects.length > 0) {
            servicesSummaryText += `• REMOVED DELIVERABLES:\n` +
              removedObjects
                .map((s) => `  - [Removed] ${s.name} (Credit Estimate: ~${s.estimatedPrice?.toLocaleString()} ETB)`)
                .join('\n') + '\n';
          }
          if (addedObjects.length > 0) {
            servicesSummaryText += `• ADDED DELIVERABLES:\n` +
              addedObjects
                .map((s) => `  - [Add-On] ${s.name} (~${s.estimatedPrice?.toLocaleString()} ETB)`)
                .join('\n') + '\n';
          }
          servicesSummaryText += `• Baseline: ${basePackagePrice.toLocaleString()} ETB | Adjustments Net Delta: ${(addedCostEstimate - removedCreditEstimate).toLocaleString()} ETB\n` +
            `• Net Target Guide Estimate: ${calculatedPackageTotal.toLocaleString()} ETB\n`;
        } else {
          servicesSummaryText += `• Customizations: No item removals or additions requested (Standard baseline scope).\n`;
        }

        servicesSummaryText += `• Coordinator Consultation Note: Official quotation and contract will itemize and lock only the agreed deliverables.\n`;
      } else {
        // Path B: Modular A-la-carte Services (No Package)
        const chosenServiceObjects = categoryServices.filter((s) =>
          formData.selectedServiceIds.includes(s.id)
        );
        finalServiceIds = formData.selectedServiceIds;
        servicesSummaryText = `\n\n[BOOKING PATH B: CUSTOM A-LA-CARTE SERVICES - NO PACKAGE]\n` +
          `Category: ${currentCategory?.title || formData.eventType}\n` +
          chosenServiceObjects
            .map((s) => `• ${s.name} (~${s.estimatedPrice?.toLocaleString()} ETB)`)
            .join('\n');
      }

      const combinedSpecialRequirements = [
        `Category: ${currentCategory?.title || formData.eventType}`,
        formData.specialRequirements ? formData.specialRequirements.trim() : null,
        servicesSummaryText
      ].filter(Boolean).join('\n');

      const finalEstimatedBudget = activePackage
        ? (calculatedPackageTotal || basePackagePrice)
        : (parseFloat(formData.budgetEstimate) || selectedServicesTotal || 0);

      const payload = {
        // Use prismaEventType for safe backend enum compatibility
        eventType: currentCategory?.prismaEventType || 'OTHER',
        title: formData.title || (activePackage ? `${activePackage.title || activePackage.name} Celebration` : `${currentCategory?.title || formData.eventType} Event`),
        preferredDate: new Date(dateStr).toISOString(),
        startTime: startDateTime,
        endTime: endDateTime,
        guestCount: parseInt(formData.guestCount, 10),
        budgetEstimate: finalEstimatedBudget,
        locationName: formData.locationName,
        locationAddress: formData.locationAddress || null,
        city: formData.city || 'Addis Ababa',
        theme: formData.theme || null,
        specialRequirements: combinedSpecialRequirements,
        packageId: activePackage?.id || null,
        serviceIds: finalServiceIds
      };

      const res = await api.createBooking(payload);
      // Clear client-side draft after successful booking creation
      clearPendingBooking();
      setRestoredFromDraft(false);
      setSuccessResult(res.data.booking);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to submit booking request. Please check required fields.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-w-3xl w-full bg-[#FFFDFC] rounded-[24px] shadow-2xl border border-[#E8DDD3] overflow-hidden my-8 animate-zoom-in max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="bg-[#C85F58] p-6 text-white relative shrink-0">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition cursor-pointer"
            aria-label="Close booking modal"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="w-4 h-4 text-[#E8B5A6]" />
            <span className="text-[11px] font-bold tracking-wider uppercase text-[#E8B5A6]">
              Azera Event Booking &amp; Services
            </span>
          </div>
          <h3 className="text-2xl font-black text-white tracking-tight">Plan Your Celebration with Azera</h3>
          <p className="text-xs text-white/85 mt-1 leading-relaxed">
            Select your event category, choose only the specific services you need, and our directors will prepare your bespoke quotation and contract.
          </p>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-4">
          {successResult ? (
            <div className="text-center py-6 space-y-4">
              <div className="w-16 h-16 rounded-full bg-[#FCECE8] text-[#B95650] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <h4 className="text-2xl font-black text-[#211D1B] tracking-tight">
                Booking Request Submitted!
              </h4>
              <p className="text-xs text-[#756B65] leading-relaxed max-w-sm mx-auto">
                Your request has been registered under reference:
                <span className="block text-sm font-bold text-[#C85F58] mt-1 font-mono">
                  {successResult.reference}
                </span>
                Our coordinator will review your selected services, verify resource availability, and prepare your official quotation.
              </p>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-left text-xs text-amber-800">
                <p className="font-semibold text-amber-900">Preferred Date Status:</p>
                <p className="mt-0.5 text-[11px]">
                  Your date is logged as <strong>Preferred Date — Not Yet Confirmed</strong>. Formal confirmation occurs after quote approval, signed contract, and verified 50% deposit.
                </p>
              </div>

              <div className="pt-4 flex gap-3 justify-center">
                <button
                  onClick={() => {
                    onClose();
                    navigate('/portal/bookings');
                  }}
                  className="px-6 py-2.5 rounded-full bg-[#C85F58] hover:bg-[#B8524B] text-white font-semibold text-xs shadow-md transition cursor-pointer"
                >
                  View My Bookings
                </button>
                <button
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-full border border-[#E8DDD3] hover:bg-slate-50 text-[#211D1B] font-semibold text-xs transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Draft Restoration Banner */}
              {restoredFromDraft && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-left flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      <strong>Welcome back!</strong> Your previously selected {activePackage ? 'package' : 'services'} and preferences have been restored.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    className="text-[11px] text-emerald-700 hover:text-emerald-900 underline shrink-0 cursor-pointer"
                  >
                    Discard draft
                  </button>
                </div>
              )}

              {/* Informative banner for unauthenticated guests */}
              {!user && (
                <div className="p-3.5 bg-[#FCECE8] border border-[#E8B5A6] rounded-xl text-left flex items-start gap-2.5 text-xs shadow-2xs">
                  <Sparkles className="w-4 h-4 text-[#C85F58] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-[#211D1B] block">Account Required to Submit Booking</span>
                    <span className="text-[#756B65] mt-0.5 block">
                      Please log in or create an account to submit your booking request. Your selected services will be saved while you complete this step.
                    </span>
                  </div>
                </div>
              )}

              {/* Warning banner for unverified customers */}
              {user && isCustomerEmailUnverified(user) && (
                <div className="p-3.5 bg-[#FCECE8] border border-[#E8B5A6] rounded-xl text-left flex items-start gap-2.5 text-xs shadow-2xs">
                  <AlertCircle className="w-4 h-4 text-[#C85F58] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-[#211D1B] block">Email Verification Required</span>
                    <span className="text-[#756B65] mt-0.5 block">
                      Please verify your email address before submitting your booking request. Your selected choices remain safely saved.
                    </span>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Package Details if preselected (Path A: Identifiable Baseline & Custom Deltas) */}
              {activePackage && (
                <div className="rounded-2xl border border-[#E8B5A6] bg-[#FFFDFC] p-4 space-y-3.5 shadow-xs">
                  {/* Original Package Baseline Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E8DDD3] pb-3">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#FCECE8] flex items-center justify-center shrink-0 text-[#C85F58]">
                        <Package className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#211D1B]">
                            {preselectedPackage.title || preselectedPackage.name}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FCECE8] text-[#C85F58]">
                            Original Package (Path A)
                          </span>
                        </div>
                        <p className="text-xs text-[#756B65] mt-0.5">{preselectedPackage.description}</p>
                        <div className="flex items-center gap-3 mt-1.5 text-[11px] text-[#756B65]">
                          <span>👥 {preselectedPackage.capacityText || 'Custom capacity'}</span>
                          <span>⏳ {preselectedPackage.durationHours ? `${preselectedPackage.durationHours} Hours` : 'Full Day'}</span>
                        </div>
                      </div>
                    </div>
                    <div className="sm:text-right shrink-0 bg-[#F7F2EC] sm:bg-transparent p-2.5 sm:p-0 rounded-xl">
                      <div className="text-[11px] text-[#756B65]">Base Investment</div>
                      <div className="text-base font-bold text-[#C85F58]">
                        {basePackagePrice.toLocaleString()} ETB
                      </div>
                    </div>
                  </div>

                  {/* Included Deliverables Checklist (Uncheck to remove and apply credit) */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-bold text-[#211D1B] uppercase tracking-wider">
                        Included Deliverables (Uncheck to remove):
                      </span>
                      {removedPackageServiceIds.length > 0 && (
                        <span className="text-[10.5px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                          {removedPackageServiceIds.length} removed (credit applied)
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {packageBaselineItems.map((service) => {
                        const isRemoved = removedPackageServiceIds.includes(service.id);
                        return (
                          <div
                            key={service.id}
                            onClick={() => handleToggleBaselineService(service.id)}
                            className={`p-3.5 rounded-2xl border text-left text-xs transition-all duration-200 cursor-pointer flex items-start gap-3 select-none ${
                              isRemoved
                                ? 'bg-amber-50/40 border-amber-200/80 opacity-60'
                                : 'bg-[#FFFDFC] border-[#E8DDD3] hover:border-[#B95650]/50 shadow-2xs'
                            }`}
                          >
                            <div className="mt-0.5 shrink-0">
                              {isRemoved ? (
                                <div className="w-4.5 h-4.5 rounded-md border-2 border-amber-300 bg-amber-50 flex items-center justify-center text-amber-700 text-[10px] font-bold">
                                  ✕
                                </div>
                              ) : (
                                <div className="w-4.5 h-4.5 rounded-md bg-[#B95650] text-white flex items-center justify-center shadow-xs">
                                  <Check className="w-3 h-3 stroke-[3]" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-1.5 mb-1">
                                <span className={`font-bold text-xs sm:text-[12.5px] leading-snug ${isRemoved ? 'line-through text-slate-400' : 'text-[#211D1B]'}`}>
                                  {service.name}
                                </span>
                                {service.estimatedPrice && (
                                  <span className={`text-[10px] font-mono font-bold shrink-0 px-1.5 py-0.5 rounded-md ${isRemoved ? 'text-amber-800 bg-amber-100/70' : 'text-[#B95650] bg-[#FCECE8]'
                                    }`}>
                                    {isRemoved ? `-${service.estimatedPrice.toLocaleString()} ETB` : `~${service.estimatedPrice.toLocaleString()} ETB`}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#756B65] leading-relaxed">
                                {isRemoved ? 'Removed from baseline package' : service.description}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Customization Toggle: Add Extra Services */}
                  <div className="pt-2 border-t border-[#E8DDD3]">
                    <button
                      type="button"
                      onClick={() => setShowPackageAddons(!showPackageAddons)}
                      className="w-full flex items-center justify-between p-2.5 rounded-xl bg-[#F7F2EC] hover:bg-[#F2ECE4] text-[#211D1B] text-xs font-semibold transition cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[#C85F58]" />
                        <span>Add Extra Services to Package ({addedServiceIds.length} added)</span>
                      </span>
                      <span className="text-[11px] font-bold text-[#C85F58]">
                        {showPackageAddons ? 'Hide Add-Ons ▲' : 'Show Add-Ons ▼'}
                      </span>
                    </button>

                    {showPackageAddons && (
                      <div className="mt-3 space-y-2.5 bg-[#FFFDFC] p-3 rounded-xl border border-[#E8DDD3]">
                        <p className="text-[11px] text-[#756B65]">
                          Select optional extra services for this event category. Your coordinator will itemize them clearly on your official quotation.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1">
                          {packageAvailableAddons.map((service) => {
                            const isAdded = addedServiceIds.includes(service.id);
                            return (
                              <div
                                key={service.id}
                                onClick={() => handleToggleAddonService(service.id)}
                                className={`p-3 rounded-2xl border text-left text-xs transition-all duration-200 cursor-pointer flex items-start gap-2.5 select-none ${
                                  isAdded
                                    ? 'bg-[#FFFDFC] border-2 border-[#B95650] shadow-[0_2px_12px_rgba(185,86,80,0.1)] ring-1 ring-[#B95650]/20'
                                    : 'bg-[#FFFDFC] border border-[#E8DDD3] hover:border-[#B95650]/40'
                                }`}
                              >
                                <div className="mt-0.5 shrink-0">
                                  {isAdded ? (
                                    <div className="w-4.5 h-4.5 rounded-md bg-[#B95650] text-white flex items-center justify-center shadow-xs">
                                      <Check className="w-3 h-3 stroke-[3]" />
                                    </div>
                                  ) : (
                                    <div className="w-4.5 h-4.5 rounded-md border-2 border-[#E8DDD3] bg-[#F7F2EC] flex items-center justify-center" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start justify-between gap-1.5">
                                    <span className={`font-bold text-xs sm:text-[12.5px] leading-snug ${isAdded ? 'text-[#B95650]' : 'text-[#211D1B]'}`}>
                                      {service.name}
                                    </span>
                                    {service.estimatedPrice && (
                                      <span className="text-[10px] text-[#B95650] font-mono font-bold shrink-0 bg-[#FCECE8] px-1.5 py-0.5 rounded border border-[#E8B5A6]">
                                        +{service.estimatedPrice.toLocaleString()} ETB
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Identifiable Package Delta & Net Calculation Box (SRS Recommendation A) */}
                  <div className="p-3 rounded-xl bg-[#F7F2EC] border border-[#E8DDD3] space-y-1.5 text-xs text-[#211D1B]">
                    <div className="font-bold text-[11px] uppercase tracking-wider text-[#756B65] flex items-center justify-between">
                      <span>Package Investment Delta Breakdown:</span>
                      <span className="text-[#C85F58]">{preselectedPackage.title}</span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#756B65]">
                      <span>Original Base Package:</span>
                      <span>{basePackagePrice.toLocaleString()} ETB</span>
                    </div>

                    {removedPackageServiceIds.length > 0 && (
                      <div className="flex items-center justify-between text-[11px] text-amber-700 font-medium">
                        <span>Removed Deliverables ({removedPackageServiceIds.length}):</span>
                        <span>-{removedCreditEstimate.toLocaleString()} ETB</span>
                      </div>
                    )}

                    {addedServiceIds.length > 0 && (
                      <div className="flex items-center justify-between text-[11px] text-[#C85F58] font-medium">
                        <span>Added Add-on Services ({addedServiceIds.length}):</span>
                        <span>+{addedCostEstimate.toLocaleString()} ETB</span>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-[#E8DDD3] font-bold text-xs">
                      <div>
                        <span className="text-[#756B65]">Estimated Adjusted Target: </span>
                        <strong className="text-[#C85F58] font-mono text-sm">
                          {calculatedPackageTotal.toLocaleString()} ETB
                        </strong>
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyCalculatedBudget}
                        className="text-[11px] text-[#C85F58] hover:underline cursor-pointer self-start sm:self-auto"
                      >
                        Apply to Budget Field
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Event Category & Preferred Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Event Category (12 Main Categories)
                  </label>
                  <select
                    name="eventType"
                    value={formData.eventType}
                    onChange={handleChange}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden bg-white text-[#211D1B] font-medium"
                  >
                    {EVENT_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.eventType}>
                        {cat.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Preferred Date
                    </label>
                    <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                      Not Yet Confirmed
                    </span>
                  </div>
                  <input
                    type="date"
                    required
                    name="preferredDate"
                    value={formData.preferredDate}
                    onChange={handleChange}
                    min={new Date().toISOString().split('T')[0]}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden"
                  />
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Subject to coordinator review &amp; resource verification.
                  </div>
                </div>
              </div>

              {/* Category-Specific Selectable Services */}
              {!preselectedPackage && categoryServices.length > 0 && (
                <div className="rounded-2xl border border-[#E8DDD3] bg-[#F7F2EC]/60 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[#E8DDD3] pb-2.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[#211D1B]">
                          Select Services for {currentCategory?.title}
                        </span>
                        <span className="rounded-full bg-[#C85F58]/10 px-2 py-0.5 text-[10px] font-bold text-[#C85F58]">
                          {formData.selectedServiceIds.length} of {categoryServices.length} selected
                        </span>
                      </div>
                      <p className="text-[11.5px] text-[#756B65] mt-0.5">
                        Choose any services a-la-carte. Coordination organizes the event; individual services supply physical items.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                      <button
                        type="button"
                        onClick={handleSelectAllServices}
                        className="text-[11px] font-semibold text-[#C85F58] hover:text-[#B8524B] underline cursor-pointer"
                      >
                        Select All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={handleClearAllServices}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {/* Checklist of Services - Spacious, Clean Tile Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 sm:max-h-96 overflow-y-auto pr-1">
                    {categoryServices.map((service) => {
                      const isSelected = formData.selectedServiceIds.includes(service.id);
                      const isCoordination = service.serviceType === 'COORDINATION';
                      return (
                        <div
                          key={service.id}
                          onClick={() => handleToggleService(service.id)}
                          className={`p-3.5 rounded-2xl border text-left transition-all duration-150 cursor-pointer flex items-start gap-3 select-none ${
                            isSelected
                              ? 'bg-[#FFFDFC] border-2 border-[#B95650] shadow-sm ring-1 ring-[#B95650]/20'
                              : 'bg-white border-[#E8DDD3] hover:border-[#B95650]/50 hover:bg-[#FDF9F6]'
                          }`}
                        >
                          <div className="mt-0.5 shrink-0">
                            {isSelected ? (
                              <div className="w-5 h-5 rounded-md bg-[#B95650] text-white flex items-center justify-center shadow-xs">
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </div>
                            ) : (
                              <div className="w-5 h-5 rounded-md border-2 border-[#D4C8BE] bg-white hover:border-[#B95650] transition-colors" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            {/* Meta row: Badge on left, Price on right */}
                            <div className="flex items-center justify-between gap-1.5 mb-1.5">
                              {isCoordination ? (
                                <span className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                  Coordination
                                </span>
                              ) : (
                                <span className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200/80">
                                  Service
                                </span>
                              )}
                              {service.estimatedPrice && (
                                <span className="text-[11px] font-bold font-mono text-[#B95650] bg-[#FCECE8] px-2 py-0.5 rounded-md shrink-0 border border-[#E8B5A6]/40">
                                  ~{service.estimatedPrice.toLocaleString()} ETB
                                </span>
                              )}
                            </div>

                            {/* Service Title - Full text, never truncated */}
                            <h4 className={`font-bold text-xs sm:text-[13px] leading-snug ${isSelected ? 'text-[#B95650]' : 'text-[#211D1B]'}`}>
                              {service.name}
                            </h4>

                            {/* Description - Clear, readable text */}
                            <p className="text-[11px] text-[#756B65] leading-relaxed mt-1">
                              {service.description}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Estimate Calculator Helper */}
                  {formData.selectedServiceIds.length > 0 && selectedServicesTotal > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-[#E8DDD3]/80 bg-white/60 p-2.5 rounded-xl">
                      <div className="text-xs text-[#211D1B]">
                        <span className="text-[#756B65]">Selected services guide estimate: </span>
                        <strong className="text-[#C85F58] font-bold font-mono text-sm">
                          {selectedServicesTotal.toLocaleString()} ETB
                        </strong>
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyCalculatedBudget}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#C85F58] bg-[#FCECE8] hover:bg-[#F9DDD6] px-2.5 py-1 rounded-lg transition-colors cursor-pointer self-start sm:self-auto"
                      >
                        <Calculator className="w-3 h-3" />
                        <span>Use as budget estimate</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Event Title */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Event Title / Reference Name
                </label>
                <input
                  type="text"
                  required
                  name="title"
                  placeholder={`e.g. ${currentCategory?.title || 'Annual'} Celebration`}
                  value={formData.title}
                  onChange={handleChange}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden"
                />
              </div>

              {/* Time Window & Full Day Toggle */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <Clock className="w-3.5 h-3.5 text-[#C85F58]" />
                    Requested Time Window
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      name="isFullDay"
                      checked={formData.isFullDay}
                      onChange={handleChange}
                      className="rounded text-[#C85F58] focus:ring-[#C85F58]"
                    />
                    <span>Full-Day Event</span>
                  </label>
                </div>

                {!formData.isFullDay && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Start Time</label>
                      <input
                        type="time"
                        name="startTime"
                        value={formData.startTime}
                        onChange={handleChange}
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">End Time</label>
                      <input
                        type="time"
                        name="endTime"
                        value={formData.endTime}
                        onChange={handleChange}
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Guests & Budget */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Expected Guest Count
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      name="guestCount"
                      min="5"
                      max="10000"
                      value={formData.guestCount}
                      onChange={handleChange}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden pl-8"
                    />
                    <Users className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {parseInt(formData.guestCount, 10) > 300 ? 'Large Scale (>300 guests)' : 'Standard Scale (≤300 guests)'}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Estimated Budget (ETB)
                    </label>
                    <span className="text-[10px] text-slate-500">Estimate only</span>
                  </div>
                  <input
                    type="number"
                    name="budgetEstimate"
                    step="1000"
                    placeholder="e.g. 150000"
                    value={formData.budgetEstimate}
                    onChange={handleChange}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden"
                  />
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Official quotation will be tailored strictly to agreed services.
                  </div>
                </div>
              </div>

              {/* Venue Location */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Venue Name / Requested Venue
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      name="locationName"
                      placeholder="e.g. Ethiopian Skylight Hotel"
                      value={formData.locationName}
                      onChange={handleChange}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden pl-8"
                    />
                    <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    City
                  </label>
                  <input
                    type="text"
                    name="city"
                    value={formData.city}
                    onChange={handleChange}
                    placeholder="Addis Ababa"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden"
                  />
                </div>
              </div>

              {/* Theme & Styling */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Theme &amp; Styling Preferences (Optional)
                </label>
                <input
                  type="text"
                  name="theme"
                  placeholder="e.g. Terracotta & Gold, Minimalist Luxury, Habesha Elegance"
                  value={formData.theme}
                  onChange={handleChange}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden"
                />
              </div>

              {/* Special Requirements & Instructions */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Special Instructions &amp; Dietary Requirements
                </label>
                <textarea
                  name="specialRequirements"
                  rows="2"
                  placeholder="Specific cultural rites, fasting menu requests, VIP protocol, sound regulations..."
                  value={formData.specialRequirements}
                  onChange={handleChange}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-[#C85F58] focus:ring-1 focus:ring-[#C85F58] outline-hidden"
                />
              </div>

              {/* Action buttons */}
              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-6 py-2.5 rounded-full bg-[#C85F58] hover:bg-[#B8524B] text-white font-semibold text-xs shadow-sm transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {loading ? (
                    'Processing...'
                  ) : !user ? (
                    <>
                      <span>Sign in to Request Booking</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  ) : isCustomerEmailUnverified(user) ? (
                    <>
                      <span>Verify Email to Submit Request</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    'Submit Booking Request'
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

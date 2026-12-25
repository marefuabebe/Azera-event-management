/**
 * Eventora - Client-Side Selection Preservation Storage
 * Securely preserves non-sensitive booking drafts (package, category, services, customization)
 * across authentication (login, registration, email verification).
 *
 * Security Note:
 * - NEVER stores passwords, auth tokens, session tokens, or sensitive personal data.
 * - Restores choices only after successful authentication and email verification.
 * - Cleared automatically upon booking submission or explicit user cancellation.
 */

const STORAGE_KEY = 'eventora_pending_booking';
const MAX_DRAFT_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Sanitize and save non-sensitive booking draft
 */
export function savePendingBooking(draft) {
  if (!draft || typeof draft !== 'object') return;

  try {
    const sanitized = {
      eventType: draft.eventType || 'WEDDING',
      categoryId: draft.categoryId || null,
      packageId: draft.packageId || draft.selectedPackage?.id || null,
      packageName: draft.packageName || draft.selectedPackage?.name || draft.selectedPackage?.title || null,
      selectedPackage: draft.selectedPackage
        ? {
            id: draft.selectedPackage.id,
            name: draft.selectedPackage.name || draft.selectedPackage.title,
            title: draft.selectedPackage.title || draft.selectedPackage.name,
            eventType: draft.selectedPackage.eventType,
            priceNumeric: draft.selectedPackage.priceNumeric,
            startingPrice: draft.selectedPackage.startingPrice,
            capacityText: draft.selectedPackage.capacityText,
            durationText: draft.selectedPackage.durationText,
            inclusions: Array.isArray(draft.selectedPackage.inclusions)
              ? draft.selectedPackage.inclusions
              : []
          }
        : null,
      selectedServiceIds: Array.isArray(draft.selectedServiceIds) ? draft.selectedServiceIds : [],
      removedPackageServiceIds: Array.isArray(draft.removedPackageServiceIds)
        ? draft.removedPackageServiceIds
        : [],
      addedServiceIds: Array.isArray(draft.addedServiceIds) ? draft.addedServiceIds : [],
      isCustomizeMode: Boolean(draft.isCustomizeMode),
      guestCount: draft.guestCount ? draft.guestCount.toString() : '200',
      budgetEstimate: draft.budgetEstimate ? draft.budgetEstimate.toString() : '150000',
      locationName: draft.locationName || 'Skylight Hotel, Addis Ababa',
      locationAddress: draft.locationAddress || '',
      city: draft.city || 'Addis Ababa',
      theme: draft.theme || '',
      specialRequirements: draft.specialRequirements || '',
      preferredDate: draft.preferredDate || '',
      startTime: draft.startTime || '10:00',
      endTime: draft.endTime || '20:00',
      isFullDay: Boolean(draft.isFullDay),
      returnUrl: sanitizeReturnUrl(draft.returnUrl),
      savedAt: Date.now()
    };

    const serialized = JSON.stringify(sanitized);

    // Save to both sessionStorage (tab-bound) and localStorage (cross-tab/verification link)
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(STORAGE_KEY, serialized);
      } catch (e) {
        // Fallback silently if sessionStorage is quota-blocked
      }

      try {
        localStorage.setItem(STORAGE_KEY, serialized);
      } catch (e) {
        // Fallback silently
      }
    }
  } catch (err) {
    console.warn('Failed to save pending booking draft:', err);
  }
}

/**
 * Retrieve saved non-sensitive booking draft, discarding if expired
 */
export function getPendingBooking() {
  if (typeof window === 'undefined') return null;

  try {
    let serialized = null;
    try {
      serialized = sessionStorage.getItem(STORAGE_KEY);
    } catch {}

    if (!serialized) {
      try {
        serialized = localStorage.getItem(STORAGE_KEY);
      } catch {}
    }

    if (!serialized) return null;

    const parsed = JSON.parse(serialized);
    if (!parsed || typeof parsed !== 'object') {
      clearPendingBooking();
      return null;
    }

    // Check expiry
    if (parsed.savedAt && Date.now() - parsed.savedAt > MAX_DRAFT_AGE_MS) {
      clearPendingBooking();
      return null;
    }

    return parsed;
  } catch (err) {
    console.warn('Failed to parse pending booking draft:', err);
    clearPendingBooking();
    return null;
  }
}

/**
 * Clear pending booking selections from client-side storage
 */
export function clearPendingBooking() {
  if (typeof window === 'undefined') return;

  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {}

  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

/**
 * Check if a valid pending booking exists
 */
export function hasPendingBooking() {
  return Boolean(getPendingBooking());
}

/**
 * Validate and sanitize return URL to prevent open redirect vulnerabilities
 */
function sanitizeReturnUrl(url) {
  if (!url || typeof url !== 'string') return '/packages?action=booking';
  // Only allow internal relative paths starting with /
  if (url.startsWith('/') && !url.startsWith('//') && !url.includes('\\')) {
    return url;
  }
  return '/packages?action=booking';
}

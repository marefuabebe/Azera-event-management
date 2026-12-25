import React from 'react';
import {
  Sparkles,
  Check,
  CheckCircle2,
  Users,
  ShieldCheck,
  FileText,
  AlertCircle
} from 'lucide-react';

/**
 * Parses raw booking specialRequirements summary text into structured data
 */
export function parseSpecialRequirements(raw) {
  if (!raw || typeof raw !== 'string') return null;

  const result = {
    userNotes: '',
    category: '',
    pathType: '', // 'PACKAGE' or 'ALACARTE'
    packageName: '',
    baselineInvestment: '',
    capacityScope: '',
    deliverables: [],
    customChanges: {
      removed: [],
      added: [],
      netDelta: '',
      isStandard: false
    },
    alacarteServices: [],
    consultationNote: ''
  };

  const text = raw.trim();

  // Check path type
  if (text.includes('[BOOKING PATH A: CURATED PACKAGE SELECTION]')) {
    result.pathType = 'PACKAGE';
  } else if (text.includes('[BOOKING PATH B: CUSTOM A-LA-CARTE SERVICES') || text.includes('NO PACKAGE')) {
    result.pathType = 'ALACARTE';
  }

  // Extract category
  const catMatch = text.match(/Category:\s*([^\n•\[]+)/i);
  if (catMatch) result.category = catMatch[1].trim();

  // Extract base package
  const pkgMatch = text.match(/Selected Base Package:\s*([^\n•]+)/i);
  if (pkgMatch) result.packageName = pkgMatch[1].trim();

  // Extract baseline investment
  const invMatch = text.match(/Baseline Investment:\s*([^\n•]+)/i);
  if (invMatch) result.baselineInvestment = invMatch[1].trim();

  // Extract capacity scope
  const capMatch = text.match(/Capacity Scope:\s*([^\n•]+)/i);
  if (capMatch) result.capacityScope = capMatch[1].trim();

  // Extract deliverables
  const delivMatch = text.match(/Standard Deliverables:\s*([^\n•]+)/i);
  if (delivMatch) {
    result.deliverables = delivMatch[1]
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean);
  }

  // Extract custom changes
  if (text.includes('No item removals or additions requested') || text.includes('Standard baseline scope')) {
    result.customChanges.isStandard = true;
  }

  // Extract removed items
  const removedBlock = text.match(/REMOVED DELIVERABLES:\s*([\s\S]*?)(?=• ADDED|• Baseline|• Customizations|• Coordinator|$)/i);
  if (removedBlock) {
    const lines = removedBlock[1]
      .split('\n')
      .map((l) => l.trim().replace(/^[-•*]\s*/, ''))
      .filter(Boolean);
    result.customChanges.removed = lines;
  }

  // Extract added items
  const addedBlock = text.match(/ADDED DELIVERABLES:\s*([\s\S]*?)(?=• Baseline|• Customizations|• Coordinator|$)/i);
  if (addedBlock) {
    const lines = addedBlock[1]
      .split('\n')
      .map((l) => l.trim().replace(/^[-•*]\s*/, ''))
      .filter(Boolean);
    result.customChanges.added = lines;
  }

  // Extract consultation note
  const consultMatch = text.match(/Coordinator Consultation Note:\s*([^\n]+)/i);
  if (consultMatch) result.consultationNote = consultMatch[1].trim();

  // Extract a-la-carte services
  if (result.pathType === 'ALACARTE') {
    const serviceLines = text
      .split('\n')
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.startsWith('•') &&
          !l.includes('Coordinator') &&
          !l.includes('Category') &&
          !l.includes('Selected Base Package')
      );
    result.alacarteServices = serviceLines.map((l) => l.replace(/^•\s*/, ''));
  }

  // Extract pure user custom notes (before [BOOKING PATH)
  const pathIndex = text.indexOf('[BOOKING PATH');
  if (pathIndex > 0) {
    const preText = text
      .substring(0, pathIndex)
      .replace(/^Category:[^\n]*\n?/i, '')
      .trim();
    if (preText && !preText.startsWith('Category:')) {
      result.userNotes = preText;
    }
  } else if (!result.pathType) {
    // Pure user text without structured prefixes
    result.userNotes = text;
  }

  return result;
}

/**
 * Beautiful, visible, and structured UI cards for Booking details
 */
export default function BookingDetailsCards({ specialRequirements }) {
  if (!specialRequirements) return null;

  const parsed = parseSpecialRequirements(specialRequirements);
  if (!parsed) return null;

  return (
    <div className="space-y-3.5">
      {/* 1. Client Personal Instructions & Dietary Notes Card (if user typed any) */}
      {parsed.userNotes && (
        <div className="p-3.5 rounded-2xl bg-[#FFFDFC] border border-[#E8DDD3] shadow-2xs">
          <div className="flex items-center gap-2 mb-1 text-[10.5px] font-bold uppercase tracking-wider text-[#B95650]">
            <FileText className="w-3.5 h-3.5 text-[#B95650]" />
            <span>Special Instructions &amp; Dietary Requirements</span>
          </div>
          <p className="text-xs text-[#211D1B] leading-relaxed pl-5 font-medium">
            {parsed.userNotes}
          </p>
        </div>
      )}

      {/* 2. Package Selection Specifications Card */}
      {parsed.pathType === 'PACKAGE' && (
        <div className="p-4 rounded-2xl bg-[#FFFDFC] border border-[#E8DDD3] shadow-xs space-y-3">
          {/* Header bar */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2.5 border-b border-[#E8DDD3]/80">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-full bg-[#FCECE8] text-[#B95650] flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5" />
              </span>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#B95650] block leading-none">
                  Curated Package Deliverables
                </span>
                <span className="font-bold text-[15px] text-[#211D1B]">
                  {parsed.packageName || 'Signature Package'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              {parsed.capacityScope && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F7F2EC] text-[#756B65] border border-[#E8DDD3] font-medium text-[11px]">
                  <Users className="w-3 h-3 text-[#B95650]" />
                  <span>{parsed.capacityScope}</span>
                </span>
              )}
              {parsed.baselineInvestment && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCECE8] text-[#B95650] border border-[#E8B5A6] font-bold text-[11px]">
                  <span>{parsed.baselineInvestment} Baseline</span>
                </span>
              )}
            </div>
          </div>

          {/* Deliverables Checklist Grid */}
          {parsed.deliverables.length > 0 && (
            <div>
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#756B65] block mb-2">
                Included Signature Deliverables ({parsed.deliverables.length} Deliverables):
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {parsed.deliverables.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 p-2.5 rounded-xl bg-[#F7F2EC]/60 border border-[#E8DDD3] text-left transition-colors hover:bg-[#F7F2EC]"
                  >
                    <span className="w-4 h-4 rounded-full bg-[#FCECE8] text-[#B95650] flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                    <span className="text-xs font-medium text-[#211D1B] leading-snug">
                      {item}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Customization Deltas / Scope */}
          {parsed.customChanges.isStandard ? (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#F7F2EC] text-xs text-[#756B65]">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong>Standard baseline scope:</strong> All signature deliverables included with zero item removals.
              </span>
            </div>
          ) : (
            <div className="space-y-2 pt-1 border-t border-[#E8DDD3]/60">
              {parsed.customChanges.removed.length > 0 && (
                <div>
                  <span className="text-[10.5px] font-bold text-amber-800 uppercase tracking-wider block mb-1">
                    Removed Items for Credit:
                  </span>
                  <div className="space-y-1">
                    {parsed.customChanges.removed.map((r, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 p-2 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-amber-900"
                      >
                        <span className="text-amber-600 font-bold">✕</span>
                        <span>{r}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {parsed.customChanges.added.length > 0 && (
                <div>
                  <span className="text-[10.5px] font-bold text-[#B95650] uppercase tracking-wider block mb-1">
                    Added Add-On Services:
                  </span>
                  <div className="space-y-1">
                    {parsed.customChanges.added.map((a, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 p-2 rounded-lg bg-[#FCECE8] border border-[#E8B5A6] text-xs text-[#B95650]"
                      >
                        <span className="font-bold">+</span>
                        <span>{a}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Consultation Note Callout */}
          {parsed.consultationNote && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-[#FCECE8]/60 border border-[#E8B5A6]/50 text-[11px] text-[#756B65]">
              <ShieldCheck className="w-4 h-4 text-[#B95650] shrink-0 mt-0.5" />
              <span>{parsed.consultationNote}</span>
            </div>
          )}
        </div>
      )}

      {/* 3. A-la-carte Services Card */}
      {parsed.pathType === 'ALACARTE' && (
        <div className="p-4 rounded-2xl bg-[#FFFDFC] border border-[#E8DDD3] shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-[#E8DDD3]/80 pb-2">
            <span className="text-xs font-bold text-[#211D1B] uppercase tracking-wider">
              Selected A-la-carte Services ({parsed.alacarteServices.length})
            </span>
            <span className="text-[10px] uppercase font-bold text-[#B95650] bg-[#FCECE8] px-2.5 py-0.5 rounded-full border border-[#E8B5A6]">
              Custom Modular Selection
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {parsed.alacarteServices.map((srv, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 p-2.5 rounded-xl bg-[#F7F2EC]/60 border border-[#E8DDD3] text-xs font-medium text-[#211D1B]"
              >
                <span className="w-4 h-4 rounded-full bg-[#FCECE8] text-[#B95650] flex items-center justify-center shrink-0">
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
                <span>{srv}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Fallback for pure unstructured text */}
      {!parsed.pathType && !parsed.userNotes && (
        <div className="p-3.5 rounded-xl bg-[#F7F2EC] border border-[#E8DDD3] text-xs text-[#211D1B] leading-relaxed">
          {specialRequirements}
        </div>
      )}
    </div>
  );
}

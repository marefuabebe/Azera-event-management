const riskRank = {
  LOW_RISK: 1,
  NEEDS_MANUAL_REVIEW: 2,
  MEDIUM_RISK: 3,
  HIGH_RISK: 4
};

const escalateRisk = (current, nextRisk) => {
  return (riskRank[nextRisk] || 0) > (riskRank[current] || 0) ? nextRisk : current;
};

const normalizeForSearch = (str) =>
  String(str || '')
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeAlphaNum = (str) =>
  normalizeForSearch(str).replace(/[^a-z0-9]/g, '');

/**
 * Generates candidate formatted numeric representations so ETB matching works cleanly across
 * commas, decimals, and OCR spacing (e.g. "25000", "25,000", "25,000.00", "25 000").
 */
const numberAppearsInText = (numVal, rawText, normalizedText) => {
  const num = Number(numVal);
  if (!Number.isFinite(num)) return false;

  const fixed2 = num.toFixed(2);
  const intPart = String(Math.round(num));
  const withCommasInt = Math.round(num).toLocaleString('en-US');
  const withCommasDec = num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const candidates = new Set([
    fixed2,
    intPart,
    withCommasInt,
    withCommasDec,
    withCommasInt.replace(/,/g, ' '),
    withCommasDec.replace(/,/g, ' ')
  ]);

  const compactDigitsOnly = String(rawText || '').replace(/[, ]+/g, '');
  for (const cand of candidates) {
    const lc = cand.toLowerCase();
    if (normalizedText.includes(lc)) return true;
  }
  return compactDigitsOnly.includes(fixed2) || compactDigitsOnly.includes(intPart);
};

const buildDateVariants = (dateIso) => {
  if (!dateIso) return [];
  const d = new Date(dateIso);
  if (isNaN(d.getTime())) return [];
  const variants = new Set();
  variants.add(
    d.toLocaleDateString('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).toLowerCase()
  );
  variants.add(
    d.toLocaleDateString('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }).toLowerCase()
  );
  const isoDay = d.toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' });
  variants.add(isoDay);
  variants.add(isoDay.replace(/-/g, '/'));
  const monthShort = d.toLocaleDateString('en-US', { timeZone: 'Africa/Addis_Ababa', month: 'short' }).toLowerCase();
  const dayNum = d.toLocaleDateString('en-US', { timeZone: 'Africa/Addis_Ababa', day: 'numeric' });
  const yearNum = d.toLocaleDateString('en-US', { timeZone: 'Africa/Addis_Ababa', year: 'numeric' });
  variants.add(`${monthShort} ${dayNum}, ${yearNum}`);
  variants.add(`${dayNum} ${monthShort} ${yearNum}`);
  return [...variants];
};

/**
 * Extracts monetary values reported right next to labeled total/deposit lines to catch
 * altered numbers even when unrelated valid numbers appear elsewhere in text.
 */
const extractLabeledEtbAmounts = (rawText, labelPattern) => {
  const text = String(rawText || '');
  const collect = (withRequiredEtb) => {
    const suffix = withRequiredEtb ? '\\s*ETB\\b' : '\\s*(?:ETB)?';
    const regex = new RegExp(`(?:${labelPattern})[^\\n\\r]{0,90}?([0-9][0-9,\\s]{0,18}(?:\\.[0-9]{1,2})?)${suffix}`, 'gi');
    const results = [];
    let match;
    while ((match = regex.exec(text)) !== null) {
      if (!match[1]) continue;
      const cleaned = match[1].replace(/[,\s]/g, '');
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed) && parsed > 0) results.push(parsed);
    }
    return results;
  };

  // Prefer explicit ETB-tagged values so dates near labels (e.g. "Due: Dec 8, 2026") aren't misread as currency
  const etbMatches = collect(true);
  return etbMatches.length > 0 ? etbMatches : collect(false);
};

/**
 * Deterministic comparison between extracted scanned document text + QR validation
 * against the immutable contract snapshot.
 */
const compareExtractedContractToSnapshot = ({
  contract = {},
  snapshot = {},
  qrValidation = {},
  ocrResult = {}
}) => {
  const rawText = String(ocrResult?.combinedText || '');
  const normText = normalizeForSearch(rawText);
  const alphaText = normalizeAlphaNum(rawText);

  const checks = [];
  let overallRiskLevel = 'LOW_RISK';

  const recordCheck = (entry) => {
    checks.push(entry);
    if (entry.status !== 'MATCH') {
      overallRiskLevel = escalateRisk(overallRiskLevel, entry.riskLevel || 'MEDIUM_RISK');
    }
  };

  // 1. OCR Readability & Scan Completeness
  const ocrStatus = ocrResult?.ocrStatus || 'FAILED';
  if (ocrStatus === 'FAILED' || ocrStatus === 'UNREADABLE' || normText.length < 40) {
    recordCheck({
      key: 'OCR_READABILITY',
      category: 'Scan Quality & Readability',
      label: 'Uploaded Document Text Extraction',
      expected: 'Clear, legible text on all contract pages',
      foundExcerpt: normText.slice(0, 120) || 'No readable text extracted',
      status: 'UNREADABLE',
      riskLevel: 'NEEDS_MANUAL_REVIEW',
      reason: `OCR extraction reported '${ocrStatus}' (confidence: ${ocrResult?.ocrConfidence ?? 'N/A'}%). Scan may be blurred, dark, or corrupted.`
    });
  } else {
    recordCheck({
      key: 'OCR_READABILITY',
      category: 'Scan Quality & Readability',
      label: 'Uploaded Document Text Extraction',
      expected: 'Readable contract text extracted',
      foundExcerpt: `Extracted ${rawText.length} characters (confidence: ${ocrResult?.ocrConfidence ?? 'native/embedded'}%)`,
      status: 'MATCH',
      riskLevel: 'LOW_RISK',
      reason: 'Document text extracted clearly.'
    });
  }

  // 2. Page Count & QR Integrity Check (Always note QR does not guarantee text authenticity)
  const expectedPages = Number(contract.originalPageCount || qrValidation.expectedTotalPages || 0);
  const detectedPages = Number(ocrResult.totalUploadedPages || qrValidation.uploadedPageCount || 0);
  const qrIssues = Array.isArray(qrValidation.issues) ? qrValidation.issues : [];

  if (expectedPages > 0 && detectedPages !== expectedPages) {
    recordCheck({
      key: 'PAGE_COUNT',
      category: 'Page Integrity',
      label: 'Total Page Count',
      expected: `${expectedPages} page(s)`,
      foundExcerpt: `${detectedPages} page(s) uploaded`,
      status: 'MISMATCH',
      riskLevel: 'HIGH_RISK',
      reason: `Uploaded file has ${detectedPages} page(s), whereas issued contract has ${expectedPages} page(s).`
    });
  } else if (detectedPages > 0) {
    recordCheck({
      key: 'PAGE_COUNT',
      category: 'Page Integrity',
      label: 'Total Page Count',
      expected: expectedPages > 0 ? `${expectedPages} page(s)` : `${detectedPages} page(s)`,
      foundExcerpt: `${detectedPages} page(s) uploaded`,
      status: 'MATCH',
      riskLevel: 'LOW_RISK',
      reason: 'Uploaded page count matches issued document.'
    });
  }

  if (qrValidation.qrStatus === 'VERIFIED_ALL_PAGES') {
    recordCheck({
      key: 'QR_VALIDATION',
      category: 'QR Identity & Sequence',
      label: 'Per-Page QR Verification',
      expected: 'Valid QR on every page matching Contract ID, Version, and Page Sequence',
      foundExcerpt: 'All uploaded page QR tokens verified (page identity only; content checked separately)',
      status: 'MATCH',
      riskLevel: 'LOW_RISK',
      reason: 'Every uploaded page passed QR ID/version/token verification.'
    });
  } else if (qrValidation.qrStatus === 'NO_QR_FOUND') {
    recordCheck({
      key: 'QR_VALIDATION',
      category: 'QR Identity & Sequence',
      label: 'Per-Page QR Verification',
      expected: 'AZRA verification QR on each printed contract page',
      foundExcerpt: 'No AZRA QR code detected on uploaded page(s)',
      status: 'MISSING',
      riskLevel: 'HIGH_RISK',
      reason: 'No valid AZRA page verification QR was decoded. Scan may be cropped, unprinted draft, or non-original document.'
    });
  } else if (qrIssues.length > 0) {
    qrIssues.forEach((issue, i) => {
      recordCheck({
        key: `QR_ISSUE_${i + 1}_${issue.code || 'ERROR'}`,
        category: 'QR Identity & Sequence',
        label: `QR Check (${issue.code || 'ISSUE'})`,
        expected: 'Valid ordered AZRA QR token matching current contract & version',
        foundExcerpt: issue.message,
        status: issue.code === 'MISSING_PAGES' || issue.code === 'MISSING_QR_CODE' ? 'MISSING' : 'MISMATCH',
        riskLevel: issue.severity || 'HIGH_RISK',
        reason: issue.message
      });
    });
  }

  // Stop detailed text matching if scan is completely unreadable
  const skipTextChecks = normText.length < 25;

  if (!skipTextChecks) {
    // 3. Contract Reference & Version Check
    const expectedRef = snapshot.contractReference || contract.contractCode || contract.contractReference;
    if (expectedRef) {
      const hasRef = normText.includes(normalizeForSearch(expectedRef));
      recordCheck({
        key: 'CONTRACT_REFERENCE',
        category: 'Document Identity',
        label: 'Contract Reference & Version',
        expected: expectedRef,
        foundExcerpt: hasRef ? expectedRef : 'Not matched in extracted text',
        status: hasRef ? 'MATCH' : 'MISSING',
        riskLevel: hasRef ? 'LOW_RISK' : 'HIGH_RISK',
        reason: hasRef
          ? `Contract reference ${expectedRef} confirmed in document text.`
          : `Expected contract reference "${expectedRef}" was not found in extracted scan text.`
      });
    }

    // 4. Company Identity & Legal Identifiers
    const companyChecks = [
      ['COMPANY_BRAND', 'Company Brand / Name', snapshot.company?.registeredLegalEntity || snapshot.company?.brandName || 'Azra Celebrations PLC'],
      ['COMPANY_TIN', 'Company TIN', snapshot.company?.tinNumber],
      ['COMPANY_REG', 'Commercial Registration', snapshot.company?.registrationNumber]
    ];
    for (const [k, label, expectedVal] of companyChecks) {
      if (!expectedVal) continue;
      const found = alphaText.includes(normalizeAlphaNum(expectedVal));
      recordCheck({
        key: k,
        category: 'Company & Regulatory Identity',
        label,
        expected: expectedVal,
        foundExcerpt: found ? expectedVal : 'Missing or altered',
        status: found ? 'MATCH' : 'MISMATCH',
        riskLevel: found ? 'LOW_RISK' : 'MEDIUM_RISK',
        reason: found ? `${label} verified.` : `${label} ("${expectedVal}") was not matched accurately in the scan.`
      });
    }

    // 5. Customer & Coordinator Information
    if (snapshot.customer?.fullName && snapshot.customer.fullName.toLowerCase() !== 'to be completed upon signing') {
      const custNameFound = alphaText.includes(normalizeAlphaNum(snapshot.customer.fullName));
      recordCheck({
        key: 'CUSTOMER_NAME',
        category: 'Customer Information',
        label: 'Client Full Legal Name',
        expected: snapshot.customer.fullName,
        foundExcerpt: custNameFound ? snapshot.customer.fullName : 'Missing or altered client name',
        status: custNameFound ? 'MATCH' : 'MISMATCH',
        riskLevel: custNameFound ? 'LOW_RISK' : 'HIGH_RISK',
        reason: custNameFound
          ? 'Client name matches contract snapshot.'
          : `Client name "${snapshot.customer.fullName}" could not be matched in uploaded text.`
      });
    }

    if (snapshot.customer?.email) {
      const emailFound = normText.includes(snapshot.customer.email.toLowerCase());
      recordCheck({
        key: 'CUSTOMER_EMAIL',
        category: 'Customer Information',
        label: 'Client Email Address',
        expected: snapshot.customer.email,
        foundExcerpt: emailFound ? 'Present' : 'Not matched',
        status: emailFound ? 'MATCH' : 'MISSING',
        riskLevel: emailFound ? 'LOW_RISK' : 'MEDIUM_RISK',
        reason: emailFound ? 'Client email verified.' : 'Client email missing or altered in scan.'
      });
    }

    if (snapshot.company?.coordinator?.fullName) {
      const coordFound = alphaText.includes(normalizeAlphaNum(snapshot.company.coordinator.fullName));
      recordCheck({
        key: 'COORDINATOR_NAME',
        category: 'Coordinator Information',
        label: 'Assigned AZRA Coordinator',
        expected: snapshot.company.coordinator.fullName,
        foundExcerpt: coordFound ? snapshot.company.coordinator.fullName : 'Not matched',
        status: coordFound ? 'MATCH' : 'MISSING',
        riskLevel: coordFound ? 'LOW_RISK' : 'MEDIUM_RISK',
        reason: coordFound ? 'Assigned coordinator name matches.' : 'Assigned coordinator name missing from scan text.'
      });
    }

    // 6. Event Details (Title, Date, Venue, Guest Count)
    if (snapshot.event?.title) {
      const titleFound = alphaText.includes(normalizeAlphaNum(snapshot.event.title));
      recordCheck({
        key: 'EVENT_TITLE',
        category: 'Event Details',
        label: 'Event Title / Occasion',
        expected: snapshot.event.title,
        foundExcerpt: titleFound ? snapshot.event.title : 'Not matched',
        status: titleFound ? 'MATCH' : 'MISMATCH',
        riskLevel: titleFound ? 'LOW_RISK' : 'HIGH_RISK',
        reason: titleFound ? 'Event title verified.' : `Event title "${snapshot.event.title}" differs or is missing.`
      });
    }

    if (snapshot.event?.preferredDateIso) {
      const dateVariants = buildDateVariants(snapshot.event.preferredDateIso);
      const dateMatched = dateVariants.some((dv) => normText.includes(dv));
      recordCheck({
        key: 'EVENT_DATE',
        category: 'Event Details',
        label: 'Scheduled Event Date',
        expected: dateVariants[0] || snapshot.event.preferredDateIso,
        foundExcerpt: dateMatched ? dateVariants.find((dv) => normText.includes(dv)) : 'Event date mismatch/missing',
        status: dateMatched ? 'MATCH' : 'MISMATCH',
        riskLevel: dateMatched ? 'LOW_RISK' : 'HIGH_RISK',
        reason: dateMatched ? 'Scheduled event date matches.' : `Expected event date (${dateVariants[0]}) missing or altered.`
      });
    }

    if (snapshot.event?.locationName) {
      const venueFound = alphaText.includes(normalizeAlphaNum(snapshot.event.locationName));
      recordCheck({
        key: 'EVENT_VENUE',
        category: 'Event Details',
        label: 'Event Venue',
        expected: snapshot.event.locationName,
        foundExcerpt: venueFound ? snapshot.event.locationName : 'Not matched',
        status: venueFound ? 'MATCH' : 'MISMATCH',
        riskLevel: venueFound ? 'LOW_RISK' : 'HIGH_RISK',
        reason: venueFound ? 'Event venue verified.' : `Event venue "${snapshot.event.locationName}" altered or missing.`
      });
    }

    if (snapshot.event?.guestCount) {
      const gcStr = String(snapshot.event.guestCount);
      const guestLabelRegex = /(?:expected\s+guest\s+count|guest\s+count)\s*:?\s*\(?([0-9]{1,6})\b/gi;
      const labeledGuestCounts = [...rawText.matchAll(guestLabelRegex)].map((m) => m[1]);
      const conflictingGuest = labeledGuestCounts.find((val) => val !== gcStr) || null;
      const guestFound =
        !conflictingGuest && new RegExp(`\\b${gcStr}\\s*(?:guests|attendees)?\\b`, 'i').test(rawText);
      recordCheck({
        key: 'EVENT_GUEST_COUNT',
        category: 'Event Details',
        label: 'Expected Guest Count',
        expected: `${gcStr} Guests`,
        foundExcerpt: conflictingGuest
          ? `Found conflicting guest count: ${conflictingGuest} (expected ${gcStr})`
          : guestFound
          ? `${gcStr} found`
          : 'Guest count mismatch/missing',
        status: guestFound ? 'MATCH' : 'MISMATCH',
        riskLevel: guestFound ? 'LOW_RISK' : 'MEDIUM_RISK',
        reason: conflictingGuest
          ? `Guest count altered to ${conflictingGuest}, expected ${gcStr}.`
          : guestFound
          ? 'Guest count verified.'
          : `Expected guest count (${gcStr}) was not matched.`
      });
    }

    // 7. Financial Amounts & 50/50 Payment Schedule
    const fin = snapshot.financials || {};
    const checkMoneyField = (key, label, expectedAmount, labelRegex = null) => {
      const num = Number(expectedAmount);
      if (!Number.isFinite(num) || num <= 0) return;

      const present = numberAppearsInText(num, rawText, normText);
      let conflictingValue = null;

      if (labelRegex) {
        const nearbyNums = extractLabeledEtbAmounts(rawText, labelRegex);
        const conflictingMatch = nearbyNums.find((v) => Math.abs(v - num) >= 0.01);
        if (conflictingMatch !== undefined) {
          conflictingValue = conflictingMatch;
        }
      }

      if (conflictingValue !== null) {
        recordCheck({
          key,
          category: 'Financials & Payment Schedule',
          label,
          expected: `${num.toLocaleString('en-US', { minimumFractionDigits: 2 })} ETB`,
          foundExcerpt: `Found ${conflictingValue.toLocaleString('en-US', { minimumFractionDigits: 2 })} ETB near "${label}"`,
          status: 'MISMATCH',
          riskLevel: 'HIGH_RISK',
          reason: `CRITICAL FINANCIAL MISMATCH: ${label} expected ${num.toLocaleString()} ETB, but document states ${conflictingValue.toLocaleString()} ETB.`
        });
      } else if (!present) {
        recordCheck({
          key,
          category: 'Financials & Payment Schedule',
          label,
          expected: `${num.toLocaleString('en-US', { minimumFractionDigits: 2 })} ETB`,
          foundExcerpt: 'Expected amount missing or altered in scan text',
          status: 'MISMATCH',
          riskLevel: 'HIGH_RISK',
          reason: `Expected ${label} amount (${num.toLocaleString()} ETB) could not be confirmed in uploaded document.`
        });
      } else {
        recordCheck({
          key,
          category: 'Financials & Payment Schedule',
          label,
          expected: `${num.toLocaleString('en-US', { minimumFractionDigits: 2 })} ETB`,
          foundExcerpt: `${num.toLocaleString('en-US', { minimumFractionDigits: 2 })} ETB matched`,
          status: 'MATCH',
          riskLevel: 'LOW_RISK',
          reason: `${label} verified.`
        });
      }
    };

    checkMoneyField('FIN_SUBTOTAL', 'Services Subtotal', fin.subtotal, 'Services Subtotal');
    if (Number(fin.discount || 0) > 0) {
      checkMoneyField('FIN_DISCOUNT', 'Approved Discount', fin.discount, 'Approved Discount');
    }
    checkMoneyField('FIN_TOTAL', 'Total Contract Sum', fin.totalAmount, 'TOTAL CONTRACT SUM|Total Contract Amount');
    checkMoneyField('FIN_INITIAL_50', '1st Initial Payment (50%)', fin.initialPaymentAmount, 'Initial 50% Payment');
    checkMoneyField('FIN_FINAL_50', '2nd Final Balance (50%)', fin.finalPaymentAmount, '50% Final Balance|Final 50% Balance');

    // 8. Agreed Services, Deliverables, Quantities & Line Totals
    const services = Array.isArray(snapshot.services) ? snapshot.services : [];
    services.forEach((srv, idx) => {
      const titleMatched = srv.serviceTitle ? alphaText.includes(normalizeAlphaNum(srv.serviceTitle)) : true;
      const lineTotalMatched = numberAppearsInText(srv.lineTotal, rawText, normText);
      const qtyMatched = new RegExp(`\\b${srv.quantity}\\b`).test(rawText);

      if (!titleMatched || !lineTotalMatched || !qtyMatched) {
        const missingBits = [];
        if (!titleMatched) missingBits.push(`service title "${srv.serviceTitle}"`);
        if (!qtyMatched) missingBits.push(`quantity (${srv.quantity})`);
        if (!lineTotalMatched) missingBits.push(`line total (${Number(srv.lineTotal).toLocaleString()} ETB)`);

        recordCheck({
          key: `SERVICE_ITEM_${idx + 1}`,
          category: 'Agreed Services & Deliverables',
          label: `Service #${idx + 1}: ${srv.serviceTitle}`,
          expected: `${srv.serviceTitle} | Qty ${srv.quantity} | ${Number(srv.lineTotal).toLocaleString()} ETB`,
          foundExcerpt: `Mismatch or missing: ${missingBits.join(', ')}`,
          status: 'MISMATCH',
          riskLevel: 'HIGH_RISK',
          reason: `Service #${idx + 1} differs or could not be verified: ${missingBits.join(', ')}.`
        });
      } else {
        recordCheck({
          key: `SERVICE_ITEM_${idx + 1}`,
          category: 'Agreed Services & Deliverables',
          label: `Service #${idx + 1}: ${srv.serviceTitle}`,
          expected: `Qty ${srv.quantity} · ${Number(srv.lineTotal).toLocaleString()} ETB`,
          foundExcerpt: 'Service title, quantity, and line price verified',
          status: 'MATCH',
          riskLevel: 'LOW_RISK',
          reason: 'Service item matches contract snapshot.'
        });
      }
    });

    // 9. Cancellation Tiers, Responsibilities & Dispute Clauses
    const tiers = snapshot.clauses?.cancellationTiers || [];
    const missingPercentages = [];
    tiers.forEach((t) => {
      const pct = `${Number(t.refundPercentage)}%`;
      if (!rawText.includes(pct)) {
        missingPercentages.push(pct);
      }
    });
    if (tiers.length > 0) {
      recordCheck({
        key: 'CLAUSE_CANCELLATION_TIERS',
        category: 'Cancellation & Refund Clauses',
        label: 'Refund Tier Schedule Percentages',
        expected: tiers.map((t) => `${t.refundPercentage}%`).join(', '),
        foundExcerpt: missingPercentages.length === 0 ? 'All cancellation percentages matched' : `Missing/altered percentages: ${missingPercentages.join(', ')}`,
        status: missingPercentages.length === 0 ? 'MATCH' : 'MISMATCH',
        riskLevel: missingPercentages.length === 0 ? 'LOW_RISK' : 'HIGH_RISK',
        reason:
          missingPercentages.length === 0
            ? 'All staged cancellation refund percentages match.'
            : `Cancellation refund percentage(s) altered or missing: ${missingPercentages.join(', ')}.`
      });
    }

    const clauses = snapshot.clauses?.responsibilities || [];
    const missingClauses = [];
    const modifiedClauses = [];
    clauses.forEach((cl) => {
      const cleanHeading = normalizeAlphaNum(String(cl.heading || '').replace(/^\d+\./, ''));
      const bodyStr = String(cl.body || '').trim();
      const firstSnippet = normalizeAlphaNum(bodyStr.slice(0, 48));
      const headingOrStartFound = Boolean(
        (cleanHeading && alphaText.includes(cleanHeading)) ||
        (firstSnippet && alphaText.includes(firstSnippet))
      );

      if (!headingOrStartFound) {
        missingClauses.push(cl);
        return;
      }

      // Verify full clause body wording (not just heading or first 48 characters)
      const bodyTokens = bodyStr
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 5);
      if (bodyTokens.length >= 4) {
        const matchedTokens = bodyTokens.filter((tok) => normText.includes(tok));
        const coverage = matchedTokens.length / bodyTokens.length;
        if (coverage < 0.65) {
          modifiedClauses.push({
            heading: cl.heading,
            coverage: Math.round(coverage * 100)
          });
        }
      }
    });

    if (clauses.length > 0) {
      const hasClauseIssues = missingClauses.length > 0 || modifiedClauses.length > 0;
      const issueSummaryParts = [];
      if (missingClauses.length > 0) {
        issueSummaryParts.push(
          `${missingClauses.length} clause(s) missing: ${missingClauses.map((c) => c.heading).slice(0, 3).join('; ')}`
        );
      }
      if (modifiedClauses.length > 0) {
        issueSummaryParts.push(
          `${modifiedClauses.length} clause wording altered: ${modifiedClauses.map((c) => `${c.heading} (${c.coverage}% match)`).slice(0, 3).join('; ')}`
        );
      }

      recordCheck({
        key: 'CLAUSE_RESPONSIBILITIES',
        category: 'Responsibilities & Terms',
        label: `Standard Agreement Clauses (${clauses.length})`,
        expected: `${clauses.length} clauses intact`,
        foundExcerpt: !hasClauseIssues
          ? 'All responsibility clauses and full text verified'
          : issueSummaryParts.join(' | '),
        status: !hasClauseIssues ? 'MATCH' : 'MISMATCH',
        riskLevel: !hasClauseIssues ? 'LOW_RISK' : 'HIGH_RISK',
        reason: !hasClauseIssues
          ? 'Contract responsibility clauses match issued template.'
          : issueSummaryParts.join('. ')
      });
    }

    if (snapshot.clauses?.disputeResolution) {
      const hasArbitration =
        normText.includes('arbitration') || normText.includes('addis ababa') || normText.includes('ethiopian');
      recordCheck({
        key: 'CLAUSE_DISPUTE',
        category: 'Governing Law & Dispute Resolution',
        label: 'Dispute Resolution & Arbitration Clause',
        expected: 'Ethiopian law / Addis Ababa arbitration clause',
        foundExcerpt: hasArbitration ? 'Arbitration & governing law terms present' : 'Dispute resolution wording missing',
        status: hasArbitration ? 'MATCH' : 'MISSING',
        riskLevel: hasArbitration ? 'LOW_RISK' : 'HIGH_RISK',
        reason: hasArbitration
          ? 'Governing law and arbitration clause present.'
          : 'Dispute resolution / Addis Ababa arbitration wording missing or altered.'
      });
    }

    // 10. Detect Unexpected / Unapproved Monetary Figures (Altered ETB Prices)
    const allowedNumbers = new Set();
    [
      fin.subtotal,
      fin.discount,
      fin.taxAndFees,
      fin.totalAmount,
      fin.initialPaymentAmount,
      fin.finalPaymentAmount,
      snapshot.event?.guestCount,
      snapshot.version,
      snapshot.quotationVersion
    ].forEach((n) => {
      const val = Number(n);
      if (Number.isFinite(val) && val > 0) allowedNumbers.add(Number(val.toFixed(2)));
    });
    services.forEach((s) => {
      [s.unitPrice, s.lineTotal, s.quantity].forEach((n) => {
        const val = Number(n);
        if (Number.isFinite(val) && val > 0) allowedNumbers.add(Number(val.toFixed(2)));
      });
    });

    const currencyRegex = /(?:ETB\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)|([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*ETB)/gi;
    const unexpectedAmounts = [];
    for (const m of rawText.matchAll(currencyRegex)) {
      const rawNum = (m[1] || m[2] || '').replace(/,/g, '');
      const parsedVal = Number(rawNum);
      if (Number.isFinite(parsedVal) && parsedVal > 0) {
        const fixedVal = Number(parsedVal.toFixed(2));
        const isAllowed = [...allowedNumbers].some((allowed) => Math.abs(allowed - fixedVal) < 0.01);
        if (!isAllowed && !unexpectedAmounts.includes(fixedVal)) {
          unexpectedAmounts.push(fixedVal);
        }
      }
    }
    if (unexpectedAmounts.length > 0) {
      recordCheck({
        key: 'UNEXPECTED_MONETARY_AMOUNT',
        category: 'Financials & Payment Schedule',
        label: 'Unrecognized ETB Amounts Detected',
        expected: 'Only contract-approved subtotal, total, deposit, and line amounts',
        foundExcerpt: unexpectedAmounts.map((v) => `${v.toLocaleString('en-US')} ETB`).join(', '),
        status: 'MISMATCH',
        riskLevel: 'HIGH_RISK',
        reason: `Suspicious unexpected monetary amount(s) detected in uploaded scan: ${unexpectedAmounts
          .map((v) => `${v.toLocaleString('en-US')} ETB`)
          .join(', ')}.`
      });
    }

    // 11. Detect Added / Unauthorized Clauses & Inserted Sentences
    const addedSegments = detectAddedUnauthorizedLines(rawText, snapshot);
    if (addedSegments.length > 0) {
      const hasHighRiskAddition = addedSegments.some((s) => s.severity === 'HIGH_RISK');
      recordCheck({
        key: 'ADDED_UNEXPECTED_TEXT',
        category: 'Unauthorized Content Additions',
        label: 'Added / Unapproved Text Detected',
        expected: 'No unapproved clauses, riders, or modified conditions added',
        foundExcerpt: addedSegments.map((s) => s.line).slice(0, 2).join(' | '),
        status: 'MISMATCH',
        riskLevel: hasHighRiskAddition ? 'HIGH_RISK' : 'MEDIUM_RISK',
        reason: `${addedSegments.length} unrecognized clause/line addition(s) detected that do not appear in the issued contract snapshot.`
      });
    }
  }

  const mismatches = checks.filter((c) => c.status === 'MISMATCH');
  const missing = checks.filter((c) => c.status === 'MISSING');
  const unreadable = checks.filter((c) => c.status === 'UNREADABLE');
  const matched = checks.filter((c) => c.status === 'MATCH');
  const highRiskCount = checks.filter((c) => c.status !== 'MATCH' && c.riskLevel === 'HIGH_RISK').length;
  const mediumRiskCount = checks.filter((c) => c.status !== 'MATCH' && c.riskLevel === 'MEDIUM_RISK').length;

  let comparisonStatus = 'MATCHED';
  if (ocrStatus === 'FAILED' || ocrStatus === 'UNREADABLE' || skipTextChecks) {
    comparisonStatus = 'UNREADABLE';
  } else if (qrValidation.missingPages?.length > 0 || (expectedPages > 0 && detectedPages < expectedPages)) {
    comparisonStatus = 'INCOMPLETE_SCAN';
  } else if (mismatches.length > 0 || missing.length > 0) {
    comparisonStatus = 'DISCREPANCIES_FOUND';
  }

  return {
    comparisonStatus,
    overallRiskLevel,
    checks,
    discrepancies: checks.filter((c) => c.status !== 'MATCH'),
    counts: {
      totalChecks: checks.length,
      matched: matched.length,
      mismatches: mismatches.length,
      missing: missing.length,
      unreadable: unreadable.length,
      highRisk: highRiskCount,
      mediumRisk: mediumRiskCount
    }
  };
};

const STANDARD_CONTRACT_VOCAB = new Set([
  'azra', 'eventora', 'celebrations', 'master', 'event', 'service', 'agreement', 'contract',
  'booking', 'quotation', 'proposal', 'schedule', 'financial', 'summary', 'payment', 'deposit',
  'initial', 'balance', 'subtotal', 'total', 'approved', 'discount', 'taxes', 'currency',
  'coordinator', 'assigned', 'client', 'customer', 'counterparty', 'expected', 'guest', 'guests',
  'count', 'venue', 'location', 'address', 'phone', 'email', 'dated', 'issued', 'valid',
  'version', 'policy', 'terms', 'conditions', 'cancellation', 'refund', 'rescheduling',
  'responsibilities', 'dispute', 'resolution', 'arbitration', 'governing', 'ethiopian', 'addis',
  'ababa', 'ethiopia', 'witness', 'witnesses', 'signature', 'signed', 'handwritten', 'stamp',
  'official', 'affix', 'document', 'verification', 'archival', 'reference', 'deliverables',
  'quantity', 'price', 'Exclusions', 'exclusions', 'special', 'page', 'pages', 'representative',
  'authorized', 'legal', 'entity', 'trading', 'license', 'registration', 'business', 'commercial',
  'confidential', 'bilateral', 'amendment', 'printed', 'paper', 'physical', 'countersigned',
  'signed above', 'designation', 'capacity', 'signing', 'location', 'party', 'parties',
  'provider', 'notice', 'thereof', 'herein', 'hereunder', 'pursuant', 'force', 'majeure',
  'liability', 'indemnity', 'plaza', 'bole', 'airport', 'road', 'above', 'required', 'detail',
  'details', 'notes', 'summary', 'stage', 'awaiting', 'remote', 'office', 'print', 'upload'
]);

const SUSPICIOUS_ADDITION_KEYWORDS = [
  'waive', 'waived', 'override', 'overrides', 'void', 'penalty', 'free', 'extra discount',
  'non-refundable', '100%', 'refund', 'fee', 'fees', 'charge', 'charges', 'liability',
  'addendum', 'amended', 'modification', 'instead', 'except', 'excluded', 'forfeit', 'bonus',
  'unlimited', 'guarantee', 'reduce', 'reduced', 'increase', 'increased', 'etb'
];

const collectSnapshotWords = (snapshot = {}) => {
  const words = new Set(STANDARD_CONTRACT_VOCAB);
  const visit = (val) => {
    if (val === null || val === undefined) return;
    if (typeof val === 'string' || typeof val === 'number') {
      String(val)
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
        .forEach((w) => words.add(w));
      return;
    }
    if (Array.isArray(val)) {
      val.forEach(visit);
      return;
    }
    if (typeof val === 'object') {
      Object.values(val).forEach(visit);
    }
  };
  visit(snapshot);
  return words;
};

const detectAddedUnauthorizedLines = (rawText = '', snapshot = {}, extraAllowedTexts = []) => {
  const allowedWords = collectSnapshotWords(snapshot);
  if (Array.isArray(extraAllowedTexts)) {
    extraAllowedTexts.forEach((txt) => {
      String(txt || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
        .forEach((w) => allowedWords.add(w));
    });
  }

  const candidateLines = String(rawText || '')
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => {
      if (line.length < 22) return false;
      if (/^\[PAGE\s+\d+\]$/i.test(line)) return false;
      if (/^\{.*"cid".*"tok".*\}$/.test(line)) return false;
      return true;
    });

  const findings = [];
  for (const line of candidateLines) {
    const words = line
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 5);

    if (words.length < 3) continue;
    const unknownWords = words.filter((w) => !allowedWords.has(w));
    const unknownRatio = unknownWords.length / words.length;

    const lowerLine = line.toLowerCase();
    const hasSuspiciousKeyword = SUSPICIOUS_ADDITION_KEYWORDS.some((kw) => lowerLine.includes(kw));

    if ((unknownWords.length >= 4 && unknownRatio >= 0.45) || (hasSuspiciousKeyword && unknownWords.length >= 2)) {
      findings.push({
        line: line.slice(0, 220),
        unknownWords: unknownWords.slice(0, 8),
        severity: hasSuspiciousKeyword ? 'HIGH_RISK' : 'MEDIUM_RISK'
      });
    }
  }

  return findings;
};

/**
 * Enriches a deterministic snapshot comparison with per-page Original-vs-Uploaded OCR comparison,
 * missing original content checks, added-text detection against the preserved original PDF text,
 * and uncertain OCR quality warnings. Never auto-approves handwritten signatures.
 */
const enrichComparisonWithPageDiffs = ({
  comparison,
  snapshot = {},
  contract = {},
  ocrResult = {},
  qrValidation = {},
  originalPageTexts = []
}) => {
  if (!comparison) return comparison;

  const nextChecks = Array.isArray(comparison.checks) ? [...comparison.checks] : [];
  const upsertCheck = (entry) => {
    const idx = nextChecks.findIndex((c) => c.key === entry.key);
    if (idx >= 0) nextChecks[idx] = entry;
    else nextChecks.push(entry);
  };

  // Re-run added text & unexpected monetary checks using exact original PDF page texts when available
  if (Array.isArray(originalPageTexts) && originalPageTexts.length > 0 && ocrResult?.combinedText) {
    const origCombined = originalPageTexts.join('\n');
    const refinedAdditions = detectAddedUnauthorizedLines(ocrResult.combinedText, snapshot, originalPageTexts);
    if (refinedAdditions.length > 0) {
      const hasHighRiskAddition = refinedAdditions.some((s) => s.severity === 'HIGH_RISK');
      upsertCheck({
        key: 'ADDED_UNEXPECTED_TEXT',
        category: 'Unauthorized Content Additions',
        label: 'Added / Unapproved Text Detected',
        expected: 'Exact original issued PDF wording without additions',
        foundExcerpt: refinedAdditions.map((s) => s.line).slice(0, 2).join(' | '),
        status: 'MISMATCH',
        riskLevel: hasHighRiskAddition ? 'HIGH_RISK' : 'MEDIUM_RISK',
        reason: `${refinedAdditions.length} extra line(s)/clause(s) detected that are absent from the original issued PDF.`
      });
    } else {
      const addIdx = nextChecks.findIndex((c) => c.key === 'ADDED_UNEXPECTED_TEXT');
      if (addIdx >= 0) nextChecks.splice(addIdx, 1);
    }

    // Clear UNEXPECTED_MONETARY_AMOUNT false positives if all extracted ETB numbers exist verbatim in original PDF
    const moneyIdx = nextChecks.findIndex((c) => c.key === 'UNEXPECTED_MONETARY_AMOUNT');
    if (moneyIdx >= 0) {
      const origNums = new Set();
      const moneyRe = /(?:ETB\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)|([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*ETB)/gi;
      for (const m of origCombined.matchAll(moneyRe)) {
        const val = Number(String(m[1] || m[2] || '').replace(/,/g, ''));
        if (Number.isFinite(val) && val > 0) origNums.add(Number(val.toFixed(2)));
      }
      const unexpectedInScan = [];
      for (const m of String(ocrResult.combinedText || '').matchAll(moneyRe)) {
        const val = Number(String(m[1] || m[2] || '').replace(/,/g, ''));
        if (Number.isFinite(val) && val > 0) {
          const fixedVal = Number(val.toFixed(2));
          const inOrig = [...origNums].some((o) => Math.abs(o - fixedVal) < 0.01);
          if (!inOrig && !unexpectedInScan.includes(fixedVal)) unexpectedInScan.push(fixedVal);
        }
      }
      if (unexpectedInScan.length === 0) {
        nextChecks.splice(moneyIdx, 1);
      } else {
        nextChecks[moneyIdx] = {
          ...nextChecks[moneyIdx],
          foundExcerpt: unexpectedInScan.map((v) => `${v.toLocaleString('en-US')} ETB`).join(', '),
          reason: `Suspicious unexpected monetary amount(s) not present in original issued PDF: ${unexpectedInScan
            .map((v) => `${v.toLocaleString('en-US')} ETB`)
            .join(', ')}.`
        };
      }
    }
  }

  // Flag uncertain / low-confidence OCR pages explicitly for manual review
  const uncertainPages = Array.isArray(ocrResult?.uncertainPages) ? ocrResult.uncertainPages : [];
  const lowAvgConfidence =
    typeof ocrResult?.ocrConfidence === 'number' &&
    ocrResult.ocrConfidence < 65 &&
    ocrResult.ocrMethod !== 'PDF_TEXT_AND_TESSERACT';

  if (uncertainPages.length > 0 || lowAvgConfidence || ['PARTIAL', 'UNREADABLE', 'FAILED'].includes(ocrResult?.ocrStatus)) {
    const uncertainList = uncertainPages.map((u) => `Pg ${u.uploadedPageIndex} (${u.reason})`).join('; ');
    upsertCheck({
      key: 'OCR_QUALITY_UNCERTAIN',
      category: 'OCR Readability & Image Clarity',
      label: 'Uncertain / Low-Confidence OCR Extraction',
      expected: 'Clear scan across all pages (>= 65% OCR confidence)',
      foundExcerpt: uncertainList || `Overall OCR ${ocrResult.ocrStatus} (${ocrResult.ocrConfidence ?? 'N/A'}%)`,
      status: ['UNREADABLE', 'FAILED'].includes(ocrResult?.ocrStatus) ? 'UNREADABLE' : 'MISMATCH',
      riskLevel: ['UNREADABLE', 'FAILED'].includes(ocrResult?.ocrStatus) ? 'HIGH_RISK' : 'MEDIUM_RISK',
      reason: `Manual visual inspection required: ${uncertainList || `OCR status is ${ocrResult.ocrStatus} (${ocrResult.ocrConfidence ?? 'N/A'}% confidence)`}.`
    });
  }

  // Per-page comparison between Original Issued PDF pages and Uploaded Document pages
  const uploadedPages = Array.isArray(ocrResult?.pages) ? ocrResult.pages : [];
  const pageValidations = Array.isArray(qrValidation?.pageValidations) ? qrValidation.pageValidations : [];
  const expectedTotal = Math.max(
    Number(contract?.originalPageCount || 0),
    Array.isArray(originalPageTexts) ? originalPageTexts.length : 0,
    uploadedPages.length
  );

  const pageComparisons = [];
  const missingOriginalSegments = [];
  const addedPageSegments = [];

  for (let pgNum = 1; pgNum <= expectedTotal; pgNum += 1) {
    const origText = String(originalPageTexts[pgNum - 1] || '').trim();
    const qrMatch = pageValidations.find((pv) => Number(pv.detectedPageNumber) === pgNum);
    const uploadedPage = qrMatch
      ? uploadedPages.find((up) => Number(up.uploadedPageIndex) === Number(qrMatch.uploadedPageIndex))
      : uploadedPages[pgNum - 1];

    const upText = String(uploadedPage?.effectiveText || '').trim();
    const origWords = origText
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 5);
    const upNorm = upText.toLowerCase();

    let similarityPercent = null;
    const missingFromPage = [];
    if (origWords.length > 0 && upText.length > 0) {
      const matchedCount = origWords.filter((w) => upNorm.includes(w)).length;
      similarityPercent = Math.round((matchedCount / origWords.length) * 100);

      const origSentences = origText
        .split(/(?<=[.!?])\s+|\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 28);
      for (const sent of origSentences) {
        const sentTokens = sent
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 5);
        if (sentTokens.length >= 4) {
          const hitRatio = sentTokens.filter((t) => upNorm.includes(t)).length / sentTokens.length;
          if (hitRatio < 0.45) {
            missingFromPage.push(sent.slice(0, 180));
          }
        }
      }
      if (similarityPercent < 55 && missingFromPage.length > 0) {
        missingOriginalSegments.push({ pageNumber: pgNum, excerpts: missingFromPage.slice(0, 3), similarityPercent });
      }
    }

    const pageAdditions = uploadedPage
      ? detectAddedUnauthorizedLines(upText, snapshot, origText ? [origText, ...originalPageTexts] : [])
      : [];
    if (pageAdditions.length > 0) {
      addedPageSegments.push({ pageNumber: pgNum, additions: pageAdditions });
    }

    const uncertainInfo = uploadedPage
      ? uncertainPages.find((u) => Number(u.uploadedPageIndex) === Number(uploadedPage.uploadedPageIndex))
      : null;

    pageComparisons.push({
      pageNumber: pgNum,
      uploadedPageIndex: uploadedPage?.uploadedPageIndex || null,
      presentInUpload: Boolean(uploadedPage),
      qrStatus: qrMatch?.status || (uploadedPage ? 'MISSING_QR' : 'MISSING_PAGE'),
      ocrConfidence: uploadedPage?.confidence ?? null,
      uncertainReason: uncertainInfo?.reason || null,
      similarityPercent,
      missingLines: missingFromPage.slice(0, 4),
      addedLines: pageAdditions.map((a) => a.line).slice(0, 4),
      originalExcerpt: origText.slice(0, 400),
      uploadedExcerpt: upText.slice(0, 400)
    });
  }

  if (missingOriginalSegments.length > 0) {
    upsertCheck({
      key: 'MISSING_ORIGINAL_CONTENT',
      category: 'Page Content Completeness',
      label: 'Original Contract Content Missing from Scan',
      expected: 'All clauses and terms from original PDF present on each page',
      foundExcerpt: missingOriginalSegments
        .map((m) => `Pg ${m.pageNumber} (${m.similarityPercent}% match): ${m.excerpts[0]}`)
        .slice(0, 2)
        .join(' | '),
      status: 'MISSING',
      riskLevel: 'HIGH_RISK',
      reason: `Significant original contract content is missing from page(s): ${missingOriginalSegments
        .map((m) => `Page ${m.pageNumber}`)
        .join(', ')}.`
    });
  }

  const mismatches = nextChecks.filter((c) => c.status === 'MISMATCH');
  const missing = nextChecks.filter((c) => c.status === 'MISSING');
  const unreadable = nextChecks.filter((c) => c.status === 'UNREADABLE');
  const matched = nextChecks.filter((c) => c.status === 'MATCH');
  const highRisk = nextChecks.filter((c) => c.status !== 'MATCH' && c.riskLevel === 'HIGH_RISK').length;
  const mediumRisk = nextChecks.filter((c) => c.status !== 'MATCH' && c.riskLevel === 'MEDIUM_RISK').length;

  let nextStatus = comparison.comparisonStatus;
  if (ocrResult?.ocrStatus === 'FAILED' || ocrResult?.ocrStatus === 'UNREADABLE') {
    nextStatus = 'UNREADABLE';
  } else if (qrValidation?.missingPages?.length > 0) {
    nextStatus = 'INCOMPLETE_SCAN';
  } else if (mismatches.length > 0 || missing.length > 0) {
    nextStatus = 'DISCREPANCIES_FOUND';
  }

  const qrHighRisk =
    Array.isArray(qrValidation?.issues) && qrValidation.issues.some((i) => i.severity === 'HIGH_RISK');
  const qrMedRisk =
    Array.isArray(qrValidation?.issues) && qrValidation.issues.some((i) => i.severity === 'MEDIUM_RISK');
  const isUnreadableScan = ['FAILED', 'UNREADABLE'].includes(ocrResult?.ocrStatus);

  let nextRisk = 'LOW_RISK';
  if (highRisk > 0 || qrHighRisk) {
    nextRisk = 'HIGH_RISK';
  } else if (mediumRisk > 0 || qrMedRisk) {
    nextRisk = 'MEDIUM_RISK';
  } else if (isUnreadableScan || ocrResult?.hasUncertainOcr) {
    nextRisk = 'NEEDS_MANUAL_REVIEW';
  }

  return {
    ...comparison,
    comparisonStatus: nextStatus,
    overallRiskLevel: nextRisk,
    checks: nextChecks,
    discrepancies: nextChecks.filter((c) => c.status !== 'MATCH'),
    pageComparisons,
    addedTextCount: addedPageSegments.reduce((s, p) => s + p.additions.length, 0),
    missingContentPages: missingOriginalSegments.map((m) => m.pageNumber),
    uncertainOcrPages: uncertainPages,
    counts: {
      totalChecks: nextChecks.length,
      matched: matched.length,
      mismatches: mismatches.length,
      missing: missing.length,
      unreadable: unreadable.length,
      highRisk,
      mediumRisk
    }
  };
};

module.exports = {
  compareExtractedContractToSnapshot,
  enrichComparisonWithPageDiffs,
  detectAddedUnauthorizedLines,
  numberAppearsInText,
  extractLabeledEtbAmounts
};

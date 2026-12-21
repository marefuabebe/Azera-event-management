const express = require('express');
const router = express.Router();
const ContractController = require('../controllers/contractController');
const { authenticate, requireRole, requireVerifiedEmail } = require('../middleware/auth');
const { parseContractMultipart } = require('../middleware/contractUpload');
const { ROLES } = require('../config/roles');

router.use(authenticate);

// 1. Template routes
router.get(
  '/templates',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  ContractController.getTemplates
);

// 2. Generate contract from accepted quotation (Coordinator or Admin)
router.post(
  '/',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  ContractController.createContract
);

// 3. List contracts (Scoped strictly to Coordinator, Admin Director, Finance, Customer)
router.get(
  '/',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  ContractController.getContracts
);

// 4. Customer-submitted physical amendment scans and authorized review
router.post(
  '/amendments/:amendmentId/signed-scan',
  requireRole(ROLES.CUSTOMER),
  requireVerifiedEmail,
  parseContractMultipart({ required: true }),
  ContractController.uploadAmendmentScan
);

router.post(
  '/amendments/:amendmentId/review',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  ContractController.reviewAmendment
);

router.post(
  '/amendments/:amendmentId/accept',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  ContractController.acceptAmendment
);

router.get(
  '/amendments/:amendmentId/pdf',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  ContractController.downloadAmendmentPdf
);

router.get(
  '/amendments/:amendmentId/signed-scan',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  ContractController.downloadAmendmentScan
);

// 5. Get contract details (Strictly Coordinator, Admin Director, Finance, Customer)
router.get(
  '/:id',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  ContractController.getContractById
);

// 6. Download / stream professional A4 PDF (Strictly Coordinator, Admin Director, Finance, Customer)
router.get(
  '/:id/pdf',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  ContractController.downloadPdf
);

// 6a. Download / stream immutable original issued A4 PDF preserved by AZRA
router.get(
  '/:id/original-pdf',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  ContractController.downloadOriginalPdf
);

// 6a-2. Download / stream company-signed scanned PDF (AZRA first physical execution)
router.get(
  '/:id/company-signed-pdf',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  ContractController.downloadCompanySignedPdf
);

// 6b. Protected private preview/download of uploaded signed physical contract document
router.get(
  '/:id/documents/:docId',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR, ROLES.FINANCE, ROLES.CUSTOMER),
  ContractController.downloadPhysicalDocument
);

// 7a. Coordinator / Admin Director uploads company-signed PDF (with optional sendImmediately)
router.post(
  '/:id/company-signed',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  parseContractMultipart({ required: true }),
  ContractController.uploadCompanySignedPdf
);

// 7b. Apply active approved company signature automatically & send to customer
router.post(
  '/:id/apply-company-signature',
  requireRole(ROLES.ADMIN_DIRECTOR),
  ContractController.applyAutomaticCompanySignature
);

router.post(
  '/:id/reissue-version',
  requireRole(ROLES.ADMIN_DIRECTOR),
  ContractController.reissueContractVersion
);

// 7. Coordinator sends company-signed contract to customer
router.post(
  '/:id/send',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  ContractController.sendContract
);

// 8. Upload signed physical contract scan from device to private storage (Customer, Coordinator or Admin)
router.post(
  '/:id/physical-scan',
  requireRole(ROLES.CUSTOMER, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  requireVerifiedEmail,
  parseContractMultipart({ required: true }),
  ContractController.uploadPhysicalScan
);

// 8b. Run or re-run local QR, OCR, and deterministic contract checks
router.post(
  '/:id/verify-analyze',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  ContractController.analyzeVerification
);

router.get(
  '/:id/verification-report',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  ContractController.getVerificationReport
);

// 9. Verify (APPROVE or REJECT) physical contract (Strictly Coordinator or Admin Director)
router.post(
  '/:id/verify-physical',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  parseContractMultipart({ required: false }),
  ContractController.verifyPhysicalContract
);

// 10. Record physical signature (Strictly enforces physical upload & verification policy)
router.post(
  '/:id/sign',
  requireRole(ROLES.CUSTOMER, ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  requireVerifiedEmail,
  ContractController.signContract
);

// 11. Executive Administration late-signing exception (Strictly ADMIN_DIRECTOR)
router.post(
  '/:id/late-signing-exception',
  requireRole(ROLES.ADMIN_DIRECTOR),
  ContractController.decideLateSigningException
);

// 12. Create amendment (Coordinator or Admin)
router.post(
  '/:id/amendments',
  requireRole(ROLES.COORDINATOR, ROLES.ADMIN_DIRECTOR),
  ContractController.createAmendment
);

module.exports = router;

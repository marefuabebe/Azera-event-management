'use strict';
const express = require('express');
const router = express.Router();
const CompanySignatureController = require('../controllers/companySignatureController');
const { authenticate, requireRole } = require('../middleware/auth');
const { parseContractMultipart } = require('../middleware/contractUpload');
const { ROLES } = require('../config/roles');

router.use(authenticate);

// Register or replace the company-level representative signature and stamp as one version.
router.post(
  '/company-assets',
  requireRole(ROLES.ADMIN_DIRECTOR),
  parseContractMultipart({ required: false }),
  CompanySignatureController.uploadCompanyAssets
);

// Approve a pending signature record — ADMIN_DIRECTOR only (optionally upload auth doc)
router.post(
  '/:id/approve',
  requireRole(ROLES.ADMIN_DIRECTOR),
  parseContractMultipart({ required: false }),
  CompanySignatureController.approveSignature
);

// Activate an approved signature for auto-sign — ADMIN_DIRECTOR only
router.post(
  '/:id/activate',
  requireRole(ROLES.ADMIN_DIRECTOR),
  CompanySignatureController.activateSignature
);

// Withdraw a company asset version — ADMIN_DIRECTOR only.
router.post(
  '/:id/withdraw',
  requireRole(ROLES.ADMIN_DIRECTOR),
  CompanySignatureController.withdrawSignature
);

// List company asset versions and audit history — ADMIN_DIRECTOR only.
router.get(
  '/',
  requireRole(ROLES.ADMIN_DIRECTOR),
  CompanySignatureController.listSignatures
);

// Stream private company signature image — ADMIN_DIRECTOR only.
router.get(
  '/:id/image',
  requireRole(ROLES.ADMIN_DIRECTOR),
  CompanySignatureController.getSignatureImage
);

// Private company stamp preview — ADMIN_DIRECTOR only.
router.get(
  '/:id/stamp',
  requireRole(ROLES.ADMIN_DIRECTOR),
  CompanySignatureController.getCompanyStamp
);

// Stream private authorization mandate document — ADMIN_DIRECTOR only.
router.get(
  '/:id/authorization-doc',
  requireRole(ROLES.ADMIN_DIRECTOR),
  CompanySignatureController.getAuthorizationDocument
);

module.exports = router;

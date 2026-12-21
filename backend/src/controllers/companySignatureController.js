'use strict';
const { sendSuccess } = require('../utils/response');
const CompanySignatureService = require('../services/companySignatureService');

class CompanySignatureController {
  /** POST /api/company-signatures/company-assets */
  static async uploadCompanyAssets(req, res, next) {
    try {
      const { representativeId, representativeTitle, uploadNotes } = req.body;
      const files = req.uploadedContractFiles || {};
      const record = await CompanySignatureService.registerOrReplaceCompanyAssets(req.user.id, {
        representativeId,
        representativeTitle,
        uploadNotes,
        signatureFile: files.signatureFile,
        stampFile: files.stampFile
      });
      return sendSuccess(res, 201, 'Company signature and stamp asset version saved privately.', { signature: record });
    } catch (err) { next(err); }
  }

  /** POST /api/company-signatures/:id/approve */
  static async approveSignature(req, res, next) {
    try {
      const { id } = req.params;
      const { officialAuthorizationRef, legalJurisdictionApproval, activateImmediately, expiresAt } = req.body;
      const authorizationDocFile =
        req.uploadedContractFiles && req.uploadedContractFiles['authorizationDoc'];
      const result = await CompanySignatureService.approveSignature(req.user.id, id, {
        officialAuthorizationRef,
        authorizationDocFile,
        legalJurisdictionApproval,
        activateImmediately: activateImmediately === true || activateImmediately === 'true',
        expiresAt
      });
      return sendSuccess(res, 200, 'Signature approved successfully.', { signature: result });
    } catch (err) { next(err); }
  }

  /** POST /api/company-signatures/:id/activate */
  static async activateSignature(req, res, next) {
    try {
      const result = await CompanySignatureService.activateSignature(req.user.id, req.params.id);
      return sendSuccess(res, 200, 'Signature activated for automatic contract signing.', { signature: result });
    } catch (err) { next(err); }
  }

  /** POST /api/company-signatures/:id/withdraw */
  static async withdrawSignature(req, res, next) {
    try {
      const { reason } = req.body;
      const result = await CompanySignatureService.withdrawSignature(req.user.id, req.params.id, { reason });
      return sendSuccess(res, 200, 'Signature withdrawn.', { signature: result });
    } catch (err) { next(err); }
  }

  /** GET /api/company-signatures */
  static async listSignatures(req, res, next) {
    try {
      const { representativeId, status, page, pageSize } = req.query;
      const result = await CompanySignatureService.listSignatures(req.user.id, { representativeId, status, page, pageSize });
      return sendSuccess(res, 200, 'Signature records retrieved.', result);
    } catch (err) { next(err); }
  }

  /** GET /api/company-signatures/:id/image */
  static async getSignatureImage(req, res, next) {
    try {
      const { buffer, mimeType, sha256 } = await CompanySignatureService.getPrivateSignatureAsset(req.user.id, req.params.id);
      const ext = mimeType === 'image/jpeg' ? 'jpg' : 'png';
      res.setHeader('Content-Type', mimeType || 'image/png');
      res.setHeader('Content-Disposition', `inline; filename="signature.${ext}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-SHA256', sha256);
      return res.send(buffer);
    } catch (err) { next(err); }
  }

  /** GET /api/company-signatures/:id/stamp */
  static async getCompanyStamp(req, res, next) {
    try {
      const { buffer, mimeType, sha256 } = await CompanySignatureService.getPrivateCompanyStampAsset(req.user.id, req.params.id);
      res.setHeader('Content-Type', mimeType || 'image/png');
      res.setHeader('Content-Disposition', 'inline; filename="azra-company-stamp.png"');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-SHA256', sha256);
      return res.send(buffer);
    } catch (err) { next(err); }
  }

  /** GET /api/company-signatures/:id/authorization-doc */
  static async getAuthorizationDocument(req, res, next) {
    try {
      const { buffer, mimeType, ext } = await CompanySignatureService.getPrivateAuthorizationDocument(req.user.id, req.params.id);
      res.setHeader('Content-Type', mimeType || 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="authorization_mandate.${ext}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(buffer);
    } catch (err) { next(err); }
  }
}

module.exports = CompanySignatureController;

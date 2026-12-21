const express = require('express');
const router = express.Router();
const CatalogController = require('../controllers/catalogController');
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/roles');

// Public Catalog routes
router.get('/categories', CatalogController.getCategories);
router.get('/services', CatalogController.getServices);
router.get('/services/:id', CatalogController.getServiceById);
router.get('/packages', CatalogController.getPackages);
router.get('/packages/:id', CatalogController.getPackageById);
router.get('/gallery', CatalogController.getGallery);
router.get('/reviews', CatalogController.getReviews);

router.get('/admin/services', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), CatalogController.getAdminServices);
router.get('/admin/packages', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), CatalogController.getAdminPackages);
router.post('/admin/services', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), CatalogController.createService);
router.patch('/admin/services/:id', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), CatalogController.updateService);
router.delete('/admin/services/:id', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), CatalogController.deleteService);

// Only the Admin Director can manage package pricing and inclusions.
router.post('/packages', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), CatalogController.createPackage);
router.put('/packages/:id', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), CatalogController.updatePackage);
router.delete('/packages/:id', authenticate, requireRole(ROLES.ADMIN_DIRECTOR), CatalogController.deletePackage);

module.exports = router;

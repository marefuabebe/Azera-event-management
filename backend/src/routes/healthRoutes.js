const express = require('express');
const config = require('../config/env');
const { checkDatabaseHealth } = require('../config/prisma');
const { successResponse, errorResponse } = require('../utils/response');

const router = express.Router();

router.get('/', async (req, res) => {
  const dbHealth = await checkDatabaseHealth();
  const isHealthy = dbHealth.status === 'connected';

  const healthData = {
    status: isHealthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    service: 'Eventora Event Management Platform API',
    version: '1.2.0',
    environment: config.nodeEnv,
    timezone: config.timezone,
    currency: config.defaultCurrency,
    database: {
      engine: 'MySQL',
      status: dbHealth.status,
      latencyMs: dbHealth.latencyMs,
      error: dbHealth.error ? 'Database connection error' : null
    }
  };

  if (!isHealthy) {
    return res.status(503).json({
      success: false,
      message: 'Service is degraded: Database connection unavailable',
      data: healthData
    });
  }

  return successResponse(res, healthData, 'System and MySQL database are healthy');
});

module.exports = router;

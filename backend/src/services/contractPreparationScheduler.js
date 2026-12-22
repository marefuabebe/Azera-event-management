'use strict';

const logger = require('../utils/logger');
const ContractService = require('./contractService');

class ContractPreparationScheduler {
  static timer = null;
  static initialTimer = null;
  static activeRun = null;

  static processPendingContracts() {
    if (this.activeRun) return this.activeRun;

    const run = ContractService.processPreparedContractsWithActiveCompanyAssets().then((result) => {
      if (result.issuedCount > 0) {
        logger.info('[ContractPreparationScheduler] Prepared contracts issued.', {
          issuedCount: result.issuedCount
        });
      }
      return result;
    });
    this.activeRun = run;
    return run.finally(() => {
      if (this.activeRun === run) this.activeRun = null;
    });
  }

  static startScheduler(intervalMs = 15000) {
    if (this.timer) return;

    this.initialTimer = setTimeout(() => {
      this.initialTimer = null;
      this.processPendingContracts().catch((error) => {
        logger.error('[ContractPreparationScheduler] Initial scan failed.', { error: error.message });
      });
    }, 8000);

    this.timer = setInterval(() => {
      this.processPendingContracts().catch((error) => {
        logger.error('[ContractPreparationScheduler] Contract scan failed.', { error: error.message });
      });
    }, intervalMs);

    if (this.initialTimer.unref) this.initialTimer.unref();
    if (this.timer.unref) this.timer.unref();
  }

  static stopScheduler() {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = ContractPreparationScheduler;

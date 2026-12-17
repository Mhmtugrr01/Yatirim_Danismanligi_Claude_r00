import { Router } from 'express';
import { runFactory, getLastBriefing, getFactoryStatus } from './orchestrator';
import { getRecentRecords, getCalibration, getMemoryPath } from './memory';

export function createFactoryRouter(): Router {
  const router = Router();

  router.get('/status', (_req, res) => {
    res.json({ success: true, status: getFactoryStatus() });
  });

  router.get('/briefing', async (req, res) => {
    try {
      const shouldRun = req.query.run === '1' || req.query.run === 'true';
      let briefing = getLastBriefing();
      if (shouldRun) {
        const result = await runFactory('MANUAL', { force: req.query.force === '1' });
        briefing = result.briefing;
      }
      res.json({ success: true, briefing: briefing || null, status: getFactoryStatus() });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Fabrika briefing üretemedi.' });
    }
  });

  router.post('/run', async (req, res) => {
    try {
      const trigger = req.body?.trigger === 'EVENT' ? 'EVENT' : 'MANUAL';
      const result = await runFactory(trigger, {
        force: Boolean(req.body?.force),
        independentAudit: req.body?.independentAudit !== false
      });
      res.json({ success: true, ...result, status: getFactoryStatus() });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Fabrika çalıştırılamadı.' });
    }
  });

  router.get('/audit', (_req, res) => {
    const briefing = getLastBriefing();
    if (!briefing) {
      return res.status(404).json({ success: false, error: 'Önce fabrika çalıştırılmalı.' });
    }
    res.json({
      success: true,
      generatedAt: briefing.generatedAt,
      audit: briefing.audit,
      dataQuality: briefing.dataQuality
    });
  });

  router.get('/agents', (_req, res) => {
    const briefing = getLastBriefing();
    if (!briefing) {
      return res.status(404).json({ success: false, error: 'Önce fabrika çalıştırılmalı.' });
    }
    res.json({ success: true, generatedAt: briefing.generatedAt, agents: briefing.agentReports });
  });

  router.get('/scenarios', (_req, res) => {
    const briefing = getLastBriefing();
    if (!briefing) {
      return res.status(404).json({ success: false, error: 'Önce fabrika çalıştırılmalı.' });
    }
    res.json({ success: true, generatedAt: briefing.generatedAt, scenarios: briefing.scenarios });
  });

  router.get('/analogs', (_req, res) => {
    const briefing = getLastBriefing();
    if (!briefing) {
      return res.status(404).json({ success: false, error: 'Önce fabrika çalıştırılmalı.' });
    }
    res.json({ success: true, generatedAt: briefing.generatedAt, analogs: briefing.analogs });
  });

  router.get('/calibration', (_req, res) => {
    res.json({ success: true, calibration: getCalibration(), memoryPath: getMemoryPath() });
  });

  router.get('/memory', (req, res) => {
    const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
    res.json({ success: true, records: getRecentRecords(limit) });
  });

  return router;
}

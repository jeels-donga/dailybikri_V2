import express from 'express';
import * as rojgarRepo from '../repositories/rojgarRepo.js';
import {
  addRojgarWorkerDocument,
  createRojgarTransactionForUser,
  createRojgarWorkerForUser,
  deleteRojgarEntryForUser,
  deleteRojgarWorkerDocument,
  deleteRojgarWorkerForUser,
  listRojgarWorkerDocuments,
  markAttendanceForUser,
  resolveWorkerDocumentAccessPayload,
  resolveWorkerMediaUrls,
  updateRojgarEntryForUser,
  updateRojgarWorkerForUser
} from '../services/rojgarService.js';
import { sendSafeError } from '../lib/security.js';
import { ROJGAR_ROLES, authenticateToken, requireRole, validateIdParam } from '../middleware/auth.js';
import { getStoreUserId } from '../../server/utils/authHelpers.js';
import { isS3Configured } from '../../server/utils/s3Storage.js';

const router = express.Router();

router.get('/api/rojgar/workers', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const workers = await rojgarRepo.listRojgarWorkersByUser(storeUserId);
    const hydrated = isS3Configured()
      ? await Promise.all(workers.map(resolveWorkerMediaUrls))
      : workers;
    res.json({ success: true, count: hydrated.length, workers: hydrated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/rojgar/workers', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await createRojgarWorkerForUser({
      targetUserId: storeUserId,
      data: req.body
    });
    res.status(201).json({
      success: true,
      worker: isS3Configured() ? await resolveWorkerMediaUrls(worker) : worker
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/api/rojgar/workers/:id', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await rojgarRepo.findRojgarWorkerById(req.params.id, storeUserId);
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    const updated = await updateRojgarWorkerForUser({
      worker,
      targetUserId: storeUserId,
      data: req.body
    });
    res.json({
      success: true,
      worker: isS3Configured() ? await resolveWorkerMediaUrls(updated) : updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/rojgar/workers/:id', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await rojgarRepo.findRojgarWorkerById(req.params.id, storeUserId);
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    const result = await deleteRojgarWorkerForUser({ worker, targetUserId: storeUserId });
    res.json({ success: true, message: `Worker "${worker.name}" deleted`, ...result });
  } catch (err) {
    return res.status(409).json({ success: false, message: err.message });
  }
});

router.get('/api/rojgar/workers/:id/documents', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [worker, documents] = await Promise.all([
      rojgarRepo.findRojgarWorkerById(req.params.id, storeUserId),
      listRojgarWorkerDocuments({ userId: storeUserId, workerId: req.params.id })
    ]);
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    res.json({
      success: true,
      count: documents.length,
      documents: documents.map((doc) => {
        const obj = { ...doc };
        delete obj.dataUrl;
        delete obj.s3Key;
        return obj;
      })
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/rojgar/workers/:id/documents/:docId', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam('id', 'docId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const document = await rojgarRepo.findRojgarWorkerDocumentById(req.params.docId, storeUserId, req.params.id);
    if (!document) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }
    res.json({ success: true, document: await resolveWorkerDocumentAccessPayload(document) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/rojgar/workers/:id/documents', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await rojgarRepo.findRojgarWorkerById(req.params.id, storeUserId);
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    const document = await addRojgarWorkerDocument({
      userId: storeUserId,
      workerId: req.params.id,
      data: req.body
    });
    const obj = { ...document };
    delete obj.s3Key;
    res.status(201).json({ success: true, document: obj });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/rojgar/workers/:id/documents/:docId', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam('id', 'docId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await rojgarRepo.findRojgarWorkerById(req.params.id, storeUserId);
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    const document = await rojgarRepo.findRojgarWorkerDocumentById(req.params.docId, storeUserId, req.params.id);
    if (!document) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }
    const result = await deleteRojgarWorkerDocument({ document, userId: storeUserId });
    res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.get('/api/rojgar/workers/:id/ledger', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [worker, entries] = await Promise.all([
      rojgarRepo.findRojgarWorkerById(req.params.id, storeUserId),
      rojgarRepo.listRojgarEntriesByUser(storeUserId, { workerId: req.params.id })
    ]);
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    res.json({ success: true, worker, entries });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/rojgar/entries', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entries = await rojgarRepo.listRojgarEntriesByUser(storeUserId, {
      workerId: req.query.workerId ? String(req.query.workerId).trim() : '',
      dateKey: req.query.dateKey ? String(req.query.dateKey).trim() : '',
      entryKind: req.query.entryKind ? String(req.query.entryKind).trim().toUpperCase() : ''
    });
    res.json({ success: true, count: entries.length, entries });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/rojgar/attendance', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const records = Array.isArray(req.body?.records)
      ? req.body.records
      : req.body?.workerId
        ? [req.body]
        : [];
    const result = await markAttendanceForUser({
      targetUserId: storeUserId,
      dateInput: req.body?.dateKey || req.body?.date,
      records,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/api/rojgar/entries', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await createRojgarTransactionForUser({
      targetUserId: storeUserId,
      data: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/api/rojgar/entries/:id', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entry = await rojgarRepo.findRojgarEntryById(req.params.id, storeUserId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Rojgar entry not found' });
    }
    const result = await updateRojgarEntryForUser({
      entry,
      targetUserId: storeUserId,
      data: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/rojgar/entries/:id', authenticateToken, requireRole(...ROJGAR_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entry = await rojgarRepo.findRojgarEntryById(req.params.id, storeUserId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Rojgar entry not found' });
    }
    const result = await deleteRojgarEntryForUser({ entry, targetUserId: storeUserId });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

export default router;

import express from 'express';
import * as usersRepo from '../repositories/usersRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import * as subscriptionsRepo from '../repositories/subscriptionsRepo.js';
import {
  activateStoreSubscription,
  countStoreSubUsers,
  extendTrialSubscription,
  getOrCreateStoreSubscription,
  getStoreStaffCounts,
  getStoreSubscriptionsForUsers,
  updateStoreSubscriptionStatus
} from '../services/subscriptionService.js';
import { sendSafeError } from '../lib/security.js';
import { authenticateToken, requireRole, validateIdParam } from '../middleware/auth.js';
import { getStoreUserId } from '../../server/utils/authHelpers.js';
import { paginateRows } from '../../server/utils/listPagination.js';
import {
  MODULE_LABELS,
  SUBSCRIPTION_PLANS,
  TRIAL_DAYS,
  TRIAL_PLAN_DEFINITION,
  getPlanDefinition,
  getPlanDurationOption,
  normalizeBillingCycle,
  normalizePlanTier
} from '../../shared/subscriptionPlans.js';

const router = express.Router();

function serializeSubscriptionRequest(reqDoc) {
  return {
    id: reqDoc.id || '',
    userId: reqDoc.userId ? String(reqDoc.userId) : '',
    requestedBy: reqDoc.requestedBy ? String(reqDoc.requestedBy) : '',
    storeName: reqDoc.storeName || '',
    ownerName: reqDoc.ownerName || '',
    ownerUsername: reqDoc.ownerUsername || '',
    ownerEmail: reqDoc.ownerEmail || '',
    ownerPhone: reqDoc.ownerPhone || '',
    planTier: reqDoc.planTier,
    billingCycle: reqDoc.billingCycle,
    priceInr: reqDoc.priceInr,
    durationMonths: reqDoc.durationMonths,
    durationDays: reqDoc.durationDays,
    paymentReference: reqDoc.paymentReference || '',
    note: reqDoc.note || '',
    status: reqDoc.status || 'pending',
    reviewedBy: reqDoc.reviewedBy ? String(reqDoc.reviewedBy) : null,
    reviewedAt: reqDoc.reviewedAt || null,
    rejectionReason: reqDoc.rejectionReason || '',
    createdAt: reqDoc.createdAt || null
  };
}

router.get('/api/subscription', authenticateToken, async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const storeOwner =
      req.user.role === 'superAdmin' || String(storeUserId) === String(req.user.id)
        ? req.user
        : await usersRepo.findUserById(storeUserId);

    const [{ doc, subscription }, reqDocs, staffCount] = await Promise.all([
      getOrCreateStoreSubscription(storeUserId, { storeOwner }),
      req.user.role === 'superAdmin'
        ? subscriptionsRepo.listAllSubscriptionRequests()
        : subscriptionsRepo.listSubscriptionRequestsByUser(storeUserId),
      countStoreSubUsers(storeUserId, { activeOnly: true })
    ]);

    const requests = (reqDocs || [])
      .slice()
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .map(serializeSubscriptionRequest);

    const activeStaffCount = subscription.isPlatformAdmin ? 0 : staffCount;
    const pendingUpgradeRequestCount = requests.filter((r) => r.status === 'pending').length;
    const allHistory = Array.isArray(doc?.history) ? [...doc.history].reverse() : [];
    const requestsResult = paginateRows(requests, req.query.cursor, req.query.limit);
    const historyResult = paginateRows(allHistory, req.query.historyCursor, req.query.limit);
    const primaryResult = req.query.paginate === 'history' ? historyResult : requestsResult;
    res.locals.skipListPagination = true;

    res.json({
      success: true,
      trialDays: TRIAL_DAYS,
      trialPlan: TRIAL_PLAN_DEFINITION,
      plans: SUBSCRIPTION_PLANS,
      moduleLabels: MODULE_LABELS,
      subscription,
      history: historyResult.rows,
      staffUsage: {
        currentCount: activeStaffCount,
        maxStaff: subscription.maxStaff
      },
      requests: requestsResult.rows,
      pendingUpgradeRequestCount,
      totalRequests: requestsResult.total,
      totalHistory: historyResult.total,
      hasMore: primaryResult.hasMore,
      nextCursor: primaryResult.nextCursor,
      pagination: {
        limit: primaryResult.limit,
        hasMore: primaryResult.hasMore,
        nextCursor: primaryResult.nextCursor
      },
      requestsPagination: {
        limit: requestsResult.limit,
        hasMore: requestsResult.hasMore,
        nextCursor: requestsResult.nextCursor
      },
      historyPagination: {
        limit: historyResult.limit,
        hasMore: historyResult.hasMore,
        nextCursor: historyResult.nextCursor
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/subscription/requests', authenticateToken, requireRole('superAdmin', 'admin'), async (req, res) => {
  try {
    const tier = normalizePlanTier(req.body?.planTier);
    const cycle = normalizeBillingCycle(req.body?.billingCycle);
    if (!tier || tier === 'trial') {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid paid plan: Base, Standard, or Enterprise.'
      });
    }
    const durationOpt = getPlanDurationOption(tier, cycle);
    if (!durationOpt) {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid billing duration: 3 Months, 6 Months, or 1 Year.'
      });
    }

    const storeUserId = getStoreUserId(req.user);
    const existingPending = await subscriptionsRepo.findPendingRequestForUser(storeUserId);
    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: 'You already have a pending plan upgrade request awaiting Super Admin approval. Cancel it first to submit a different plan.'
      });
    }

    const storeSettings = await settingsRepo.findSettingsByUserId(storeUserId);
    const createdReq = await subscriptionsRepo.createSubscriptionRequest({
      userId: storeUserId,
      requestedBy: req.user.id,
      storeName: storeSettings?.storeName || '',
      ownerName: req.user.name,
      ownerUsername: req.user.username,
      ownerEmail: req.user.email || '',
      ownerPhone: req.user.phone || '',
      planTier: tier,
      billingCycle: cycle,
      priceInr: durationOpt.priceInr,
      durationMonths: durationOpt.months,
      durationDays: durationOpt.days,
      paymentReference: String(req.body?.paymentReference || '').trim(),
      note: String(req.body?.note || '').trim(),
      status: 'pending'
    });

    res.status(201).json({
      success: true,
      message: `Upgrade request for ${getPlanDefinition(tier).name} (${durationOpt.label} • ₹${durationOpt.priceInr}) submitted to Super Admin.`,
      request: serializeSubscriptionRequest(createdReq)
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/subscription/requests/:id', authenticateToken, requireRole('superAdmin', 'admin'), validateIdParam(), async (req, res) => {
  try {
    const reqDoc = await subscriptionsRepo.findSubscriptionRequestById(req.params.id);
    if (!reqDoc) {
      return res.status(404).json({ success: false, message: 'Upgrade request not found.' });
    }
    const storeUserId = getStoreUserId(req.user);
    if (req.user.role !== 'superAdmin' && String(reqDoc.userId) !== String(storeUserId)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }
    if (req.user.role !== 'superAdmin' && reqDoc.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'Only pending requests can be cancelled.' });
    }
    await subscriptionsRepo.deleteSubscriptionRequestById(reqDoc.id);
    res.json({ success: true, message: 'Subscription request removed.' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/subscription/admin/stores', authenticateToken, requireRole('superAdmin'), async (req, res) => {
  try {
    const [adminUsers, allRequests] = await Promise.all([
      usersRepo.listUsersByRoles(['admin']),
      subscriptionsRepo.listAllSubscriptionRequests()
    ]);

    const adminList = adminUsers || [];
    const adminIds = adminList.map((u) => String(u.id));
    const [allSettings, subscriptionsByUser, staffCountsByUser] = await Promise.all([
      settingsRepo.findSettingsByUserIds(adminIds),
      getStoreSubscriptionsForUsers(adminList),
      getStoreStaffCounts(adminIds)
    ]);

    const settingsByUser = new Map((allSettings || []).map((s) => [String(s.userId), s]));
    const stores = adminList.map((adminUser) => {
      const uid = String(adminUser.id);
      const subscriptionEntry = subscriptionsByUser.get(uid) || {};
      const counts = staffCountsByUser.get(uid) || { active: 0, total: 0 };
      const storeSetting = settingsByUser.get(uid);
      return {
        userId: uid,
        name: adminUser.name,
        username: adminUser.username,
        email: adminUser.email || '',
        phone: adminUser.phone || '',
        isActive: adminUser.isActive !== false,
        storeName: storeSetting?.storeName || '',
        staffCount: counts.active,
        totalStaffCount: counts.total,
        subscription: subscriptionEntry.subscription,
        createdAt: adminUser.createdAt || null
      };
    });

    stores.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const requests = (allRequests || [])
      .slice()
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .map(serializeSubscriptionRequest);

    const pendingRequestCount = requests.filter((r) => r.status === 'pending').length;
    const storesResult = paginateRows(stores, req.query.cursor, req.query.limit, req.query.offset);
    const requestsResult = paginateRows(requests, req.query.requestsCursor, req.query.limit);
    const primaryResult = req.query.paginate === 'requests' ? requestsResult : storesResult;
    res.locals.skipListPagination = true;

    res.json({
      success: true,
      stores: storesResult.rows,
      requests: requestsResult.rows,
      pendingRequestCount,
      totalStores: storesResult.total,
      totalRequests: requestsResult.total,
      hasMore: primaryResult.hasMore,
      nextCursor: primaryResult.nextCursor,
      pagination: {
        limit: primaryResult.limit,
        hasMore: primaryResult.hasMore,
        nextCursor: primaryResult.nextCursor
      },
      storesPagination: {
        limit: storesResult.limit,
        hasMore: storesResult.hasMore,
        nextCursor: storesResult.nextCursor
      },
      requestsPagination: {
        limit: requestsResult.limit,
        hasMore: requestsResult.hasMore,
        nextCursor: requestsResult.nextCursor
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/subscription/admin/stores/:storeUserId/activate', authenticateToken, requireRole('superAdmin'), validateIdParam('storeUserId'), async (req, res) => {
  try {
    const targetAdmin = await usersRepo.findUserById(req.params.storeUserId);
    if (!targetAdmin || targetAdmin.role !== 'admin') {
      return res.status(404).json({ success: false, message: 'Store Admin account not found.' });
    }

    const tier = normalizePlanTier(req.body?.planTier);
    const cycle = normalizeBillingCycle(req.body?.billingCycle);
    const durationOpt = getPlanDurationOption(tier, cycle);
    if (!tier || tier === 'trial' || !durationOpt) {
      return res.status(400).json({
        success: false,
        message: 'Valid paid planTier (base, standard, enterprise) and billingCycle (3m, 6m, 12m) are required.'
      });
    }

    const { subscription } = await activateStoreSubscription({
      storeUserId: targetAdmin.id,
      planTier: tier,
      billingCycle: cycle,
      actorUser: req.user,
      paymentReference: req.body?.paymentReference || '',
      note: req.body?.note || '',
      extendCurrent: Boolean(req.body?.extendCurrent)
    });

    const userRequests = await subscriptionsRepo.listSubscriptionRequestsByUser(targetAdmin.id);
    for (const pr of userRequests || []) {
      if (pr.status === 'pending') {
        await subscriptionsRepo.updateSubscriptionRequest(pr.id, {
          status: 'approved',
          reviewedBy: req.user.id,
          reviewedAt: new Date()
        });
      }
    }

    res.json({
      success: true,
      message: `Activated ${getPlanDefinition(tier).name} (${durationOpt.label} • ₹${durationOpt.priceInr}) for ${targetAdmin.name}.`,
      subscription
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/api/subscription/admin/stores/:storeUserId/extend-trial', authenticateToken, requireRole('superAdmin'), validateIdParam('storeUserId'), async (req, res) => {
  try {
    const targetAdmin = await usersRepo.findUserById(req.params.storeUserId);
    if (!targetAdmin || targetAdmin.role !== 'admin') {
      return res.status(404).json({ success: false, message: 'Store Admin account not found.' });
    }

    const days = Math.max(1, Math.min(365, Number(req.body?.days) || TRIAL_DAYS));
    const { subscription } = await extendTrialSubscription({
      storeUserId: targetAdmin.id,
      extraDays: days,
      actorUser: req.user,
      note: req.body?.note || ''
    });

    res.json({
      success: true,
      message: `Extended trial by ${days} day(s) for ${targetAdmin.name}.`,
      subscription
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/api/subscription/admin/stores/:storeUserId/status', authenticateToken, requireRole('superAdmin'), validateIdParam('storeUserId'), async (req, res) => {
  try {
    const targetAdmin = await usersRepo.findUserById(req.params.storeUserId);
    if (!targetAdmin || targetAdmin.role !== 'admin') {
      return res.status(404).json({ success: false, message: 'Store Admin account not found.' });
    }

    const status = String(req.body?.status || '').trim().toLowerCase();
    const { subscription } = await updateStoreSubscriptionStatus({
      storeUserId: targetAdmin.id,
      status,
      actorUser: req.user,
      note: req.body?.note || ''
    });

    res.json({
      success: true,
      message: `Updated subscription status to ${status} for ${targetAdmin.name}.`,
      subscription
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/api/subscription/admin/requests/:id/approve', authenticateToken, requireRole('superAdmin'), validateIdParam(), async (req, res) => {
  try {
    const reqDoc = await subscriptionsRepo.findSubscriptionRequestById(req.params.id);
    if (!reqDoc) {
      return res.status(404).json({ success: false, message: 'Subscription request not found.' });
    }
    if (reqDoc.status !== 'pending') {
      return res.status(400).json({ success: false, message: `Request is already ${reqDoc.status}.` });
    }

    const { subscription } = await activateStoreSubscription({
      storeUserId: reqDoc.userId,
      planTier: reqDoc.planTier,
      billingCycle: reqDoc.billingCycle,
      actorUser: req.user,
      paymentReference: req.body?.paymentReference || reqDoc.paymentReference || '',
      note: req.body?.note || reqDoc.note || '',
      extendCurrent: Boolean(req.body?.extendCurrent)
    });

    const updated = await subscriptionsRepo.updateSubscriptionRequest(reqDoc.id, {
      status: 'approved',
      reviewedBy: req.user.id,
      reviewedAt: new Date()
    });

    res.json({
      success: true,
      message: `Approved ${getPlanDefinition(reqDoc.planTier).name} (${reqDoc.billingCycle}) for ${reqDoc.storeName || reqDoc.ownerName}.`,
      subscription,
      request: serializeSubscriptionRequest(updated)
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/api/subscription/admin/requests/:id/reject', authenticateToken, requireRole('superAdmin'), validateIdParam(), async (req, res) => {
  try {
    const reqDoc = await subscriptionsRepo.findSubscriptionRequestById(req.params.id);
    if (!reqDoc) {
      return res.status(404).json({ success: false, message: 'Subscription request not found.' });
    }
    if (reqDoc.status !== 'pending') {
      return res.status(400).json({ success: false, message: `Request is already ${reqDoc.status}.` });
    }

    const updated = await subscriptionsRepo.updateSubscriptionRequest(reqDoc.id, {
      status: 'rejected',
      rejectionReason: String(req.body?.reason || '').trim(),
      reviewedBy: req.user.id,
      reviewedAt: new Date()
    });

    res.json({
      success: true,
      message: `Rejected upgrade request for ${reqDoc.storeName || reqDoc.ownerName}.`,
      request: serializeSubscriptionRequest(updated)
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

export default router;

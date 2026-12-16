import mongoose from 'mongoose';
import Subscription from '../models/Subscription.js';
import User from '../models/User.js';
import {
  TRIAL_DAYS,
  addDays,
  addDurationMonths,
  evaluateSubscriptionState,
  getPlanDurationOption,
  normalizeBillingCycle,
  normalizePlanTier
} from '../../shared/subscriptionPlans.js';
import { SUB_USER_ROLES } from './authHelpers.js';

export function isSubscriptionStoreAvailable() {
  return mongoose.connection.readyState === 1 || Boolean(Subscription.findOne?.mock);
}

export function isSubscriptionRequestStoreAvailable() {
  return mongoose.connection.readyState === 1 || Boolean(
    (Subscription.findOne?.mock) // SubscriptionRequest mocked alongside Subscription in tests
  );
}

function buildFallbackTrialSnapshot(storeUserId, now = new Date()) {
  const trialEndsAt = addDays(now, TRIAL_DAYS);
  return evaluateSubscriptionState(
    {
      userId: storeUserId,
      planTier: 'trial',
      billingCycle: 'trial_15d',
      priceInr: 0,
      status: 'trial',
      trialDays: TRIAL_DAYS,
      trialStartsAt: now,
      trialEndsAt,
      startsAt: now,
      endsAt: trialEndsAt
    },
    now
  );
}

export async function initializeTrialSubscriptionForUser(
  storeUserId,
  { actorUser = null, now = new Date(), note = '15-day free trial started automatically' } = {}
) {
  if (!storeUserId) return null;
  if (!isSubscriptionStoreAvailable()) {
    return {
      doc: null,
      subscription: buildFallbackTrialSnapshot(storeUserId, now)
    };
  }

  let doc = await Subscription.findOne({ userId: storeUserId });
  if (!doc) {
    const trialEndsAt = addDays(now, TRIAL_DAYS);
    doc = await Subscription.create({
      userId: storeUserId,
      planTier: 'trial',
      billingCycle: 'trial_15d',
      priceInr: 0,
      status: 'trial',
      trialDays: TRIAL_DAYS,
      trialStartsAt: now,
      trialEndsAt,
      startsAt: now,
      endsAt: trialEndsAt,
      activatedBy: actorUser?._id || null,
      activatedAt: now,
      notes: note,
      history: [
        {
          action: 'trial_started',
          planTier: 'trial',
          billingCycle: 'trial_15d',
          priceInr: 0,
          startsAt: now,
          endsAt: trialEndsAt,
          actorId: actorUser?._id || null,
          actorName: actorUser?.name || 'System',
          note,
          createdAt: now
        }
      ]
    });
  }

  return {
    doc,
    subscription: evaluateSubscriptionState(doc, now)
  };
}

export async function getOrCreateStoreSubscription(
  storeUserId,
  { storeOwner = null, now = new Date() } = {}
) {
  if (!storeUserId) {
    return { doc: null, subscription: buildFallbackTrialSnapshot(null, now) };
  }

  let owner = storeOwner;
  if (!owner && (mongoose.connection.readyState === 1 || Boolean(User.findById?.mock))) {
    owner = await User.findById(storeUserId);
  }

  if (owner?.role === 'superAdmin') {
    return {
      doc: null,
      subscription: evaluateSubscriptionState(null, now, { isPlatformAdmin: true })
    };
  }

  if (!isSubscriptionStoreAvailable()) {
    return {
      doc: null,
      subscription: buildFallbackTrialSnapshot(storeUserId, now)
    };
  }

  let doc = await Subscription.findOne({ userId: storeUserId });
  if (!doc) {
    return initializeTrialSubscriptionForUser(storeUserId, { now });
  }

  const evaluated = evaluateSubscriptionState(doc, now);
  if (evaluated.isExpired && doc.status !== 'expired' && doc.status !== 'cancelled') {
    doc.status = 'expired';
    if (typeof doc.save === 'function') {
      await doc.save();
    }
  }

  return { doc, subscription: evaluated };
}

export async function activateStoreSubscription({
  storeUserId,
  planTier,
  billingCycle,
  actorUser = null,
  paymentReference = '',
  note = '',
  extendCurrent = false,
  now = new Date()
}) {
  const tier = normalizePlanTier(planTier);
  const cycle = normalizeBillingCycle(billingCycle);
  if (!tier || tier === 'trial') {
    throw new Error('Invalid paid plan tier. Choose base, standard, or enterprise.');
  }
  const durationOpt = getPlanDurationOption(tier, cycle);
  if (!durationOpt) {
    throw new Error('Invalid billing cycle. Choose 3m, 6m, or 12m.');
  }

  const existing = await Subscription.findOne({ userId: storeUserId });
  const existingEval = existing ? evaluateSubscriptionState(existing, now) : null;

  let startsAt = now;
  let anchorEndFrom = now;
  if (
    extendCurrent &&
    existingEval &&
    !existingEval.isExpired &&
    existingEval.planTier === tier &&
    existing.endsAt &&
    new Date(existing.endsAt).getTime() > now.getTime()
  ) {
    startsAt = existing.startsAt || now;
    anchorEndFrom = new Date(existing.endsAt);
  }

  const endsAt = addDurationMonths(anchorEndFrom, durationOpt.months);
  const historyEntry = {
    action: 'plan_activated',
    planTier: tier,
    billingCycle: cycle,
    priceInr: durationOpt.priceInr,
    startsAt,
    endsAt,
    actorId: actorUser?._id || null,
    actorName: actorUser?.name || 'Super Admin',
    paymentReference: String(paymentReference || '').trim(),
    note: String(note || '').trim() || `Activated ${tier} (${durationOpt.label})`,
    createdAt: now
  };

  let doc = existing;
  if (!doc) {
    doc = await Subscription.create({
      userId: storeUserId,
      planTier: tier,
      billingCycle: cycle,
      priceInr: durationOpt.priceInr,
      status: 'active',
      trialDays: TRIAL_DAYS,
      trialStartsAt: now,
      trialEndsAt: now,
      startsAt,
      endsAt,
      activatedBy: actorUser?._id || null,
      activatedAt: now,
      paymentReference: historyEntry.paymentReference,
      notes: historyEntry.note,
      history: [historyEntry]
    });
  } else {
    doc.planTier = tier;
    doc.billingCycle = cycle;
    doc.priceInr = durationOpt.priceInr;
    doc.status = 'active';
    doc.startsAt = startsAt;
    doc.endsAt = endsAt;
    doc.activatedBy = actorUser?._id || null;
    doc.activatedAt = now;
    if (historyEntry.paymentReference) {
      doc.paymentReference = historyEntry.paymentReference;
    }
    if (note) {
      doc.notes = String(note).trim();
    }
    doc.history = [...(Array.isArray(doc.history) ? doc.history : []), historyEntry];
    await doc.save();
  }

  return {
    doc,
    subscription: evaluateSubscriptionState(doc, now)
  };
}

export async function extendTrialSubscription({
  storeUserId,
  extraDays = TRIAL_DAYS,
  actorUser = null,
  note = '',
  now = new Date()
}) {
  const days = Math.max(1, Math.min(365, Number(extraDays) || TRIAL_DAYS));
  let doc = await Subscription.findOne({ userId: storeUserId });

  const baseDate =
    doc?.endsAt && new Date(doc.endsAt).getTime() > now.getTime()
      ? new Date(doc.endsAt)
      : now;
  const newEndsAt = addDays(baseDate, days);
  const historyEntry = {
    action: 'trial_extended',
    planTier: 'trial',
    billingCycle: 'trial_15d',
    priceInr: 0,
    startsAt: doc?.trialStartsAt || now,
    endsAt: newEndsAt,
    actorId: actorUser?._id || null,
    actorName: actorUser?.name || 'Super Admin',
    note: String(note || '').trim() || `Trial extended by ${days} days`,
    createdAt: now
  };

  if (!doc) {
    doc = await Subscription.create({
      userId: storeUserId,
      planTier: 'trial',
      billingCycle: 'trial_15d',
      priceInr: 0,
      status: 'trial',
      trialDays: days,
      trialStartsAt: now,
      trialEndsAt: newEndsAt,
      startsAt: now,
      endsAt: newEndsAt,
      activatedBy: actorUser?._id || null,
      activatedAt: now,
      notes: historyEntry.note,
      history: [historyEntry]
    });
  } else {
    doc.planTier = 'trial';
    doc.billingCycle = 'trial_15d';
    doc.priceInr = 0;
    doc.status = 'trial';
    doc.trialEndsAt = newEndsAt;
    doc.endsAt = newEndsAt;
    if (!doc.startsAt) doc.startsAt = now;
    if (!doc.trialStartsAt) doc.trialStartsAt = now;
    doc.notes = historyEntry.note;
    doc.history = [...(Array.isArray(doc.history) ? doc.history : []), historyEntry];
    await doc.save();
  }

  return {
    doc,
    subscription: evaluateSubscriptionState(doc, now)
  };
}

export async function updateStoreSubscriptionStatus({
  storeUserId,
  status,
  actorUser = null,
  note = '',
  now = new Date()
}) {
  if (!['expired', 'cancelled'].includes(status)) {
    throw new Error('Status must be expired or cancelled.');
  }

  let doc = await Subscription.findOne({ userId: storeUserId });
  if (!doc) {
    const initialized = await initializeTrialSubscriptionForUser(storeUserId, { actorUser, now });
    doc = initialized.doc;
  }

  doc.status = status;
  if (doc.endsAt && new Date(doc.endsAt).getTime() > now.getTime()) {
    doc.endsAt = now;
  }
  doc.notes = String(note || '').trim() || `Marked as ${status} by Super Admin`;
  doc.history = [
    ...(Array.isArray(doc.history) ? doc.history : []),
    {
      action: 'status_updated',
      planTier: doc.planTier,
      billingCycle: doc.billingCycle,
      priceInr: doc.priceInr,
      startsAt: doc.startsAt,
      endsAt: doc.endsAt,
      actorId: actorUser?._id || null,
      actorName: actorUser?.name || 'Super Admin',
      note: doc.notes,
      createdAt: now
    }
  ];
  await doc.save();

  return {
    doc,
    subscription: evaluateSubscriptionState(doc, now)
  };
}

export async function countStoreSubUsers(storeUserId, { excludeUserId = null, activeOnly = false } = {}) {
  if (!storeUserId) return 0;
  const targetOwnerId = String(storeUserId);
  const allUsers = await User.find({ role: { $in: SUB_USER_ROLES } }, '_id ownerId createdBy isActive');
  return (allUsers || []).filter((u) => {
    if (excludeUserId && String(u._id || u.id) === String(excludeUserId)) return false;
    if (activeOnly && u.isActive === false) return false;
    const owner = u.ownerId ? String(u.ownerId) : (u.createdBy ? String(u.createdBy) : '');
    return owner === targetOwnerId;
  }).length;
}

/**
 * Batch staff counts for many store owners in one query.
 * Returns Map<ownerId, { active, total }>.
 */
export async function getStoreStaffCounts(ownerIds = []) {
  const ids = Array.from(new Set((ownerIds || []).map((id) => String(id || '').trim()).filter(Boolean)));
  const counts = new Map(ids.map((id) => [id, { active: 0, total: 0 }]));
  if (ids.length === 0) return counts;
  const idSet = new Set(ids);
  const allUsers = await User.find({ role: { $in: SUB_USER_ROLES } }, '_id ownerId createdBy isActive');
  for (const u of allUsers || []) {
    const owner = u.ownerId ? String(u.ownerId) : (u.createdBy ? String(u.createdBy) : '');
    if (!idSet.has(owner)) continue;
    const entry = counts.get(owner);
    entry.total += 1;
    if (u.isActive !== false) entry.active += 1;
  }
  return counts;
}

/**
 * Batch subscription lookup/creation for a list of store owners.
 * Returns Map<ownerId, { doc, subscription }>.
 */
export async function getStoreSubscriptionsForUsers(storeOwners = [], { now = new Date() } = {}) {
  const owners = Array.isArray(storeOwners) ? storeOwners.filter(Boolean) : [];
  const results = new Map();
  if (owners.length === 0) return results;

  const ids = owners.map((owner) => owner._id || owner.id).filter(Boolean);
  const available = isSubscriptionStoreAvailable();
  const docs = available && ids.length > 0
    ? await Subscription.find({ userId: { $in: ids } })
    : [];
  const byUser = new Map((docs || []).map((doc) => [String(doc.userId), doc]));

  for (const owner of owners) {
    const uid = String(owner._id || owner.id || '');
    if (!uid) continue;
    if (owner.role === 'superAdmin') {
      results.set(uid, {
        doc: null,
        subscription: evaluateSubscriptionState(null, now, { isPlatformAdmin: true })
      });
      continue;
    }
    if (!available) {
      results.set(uid, { doc: null, subscription: buildFallbackTrialSnapshot(uid, now) });
      continue;
    }

    let doc = byUser.get(uid);
    if (!doc) {
      const trialEndsAt = addDays(now, TRIAL_DAYS);
      doc = await Subscription.create({
        userId: owner._id || uid,
        planTier: 'trial',
        billingCycle: 'trial_15d',
        priceInr: 0,
        status: 'trial',
        trialDays: TRIAL_DAYS,
        trialStartsAt: now,
        trialEndsAt,
        startsAt: now,
        endsAt: trialEndsAt,
        activatedBy: null,
        activatedAt: now,
        notes: '15-day free trial started automatically',
        history: [
          {
            action: 'trial_started',
            planTier: 'trial',
            billingCycle: 'trial_15d',
            priceInr: 0,
            startsAt: now,
            endsAt: trialEndsAt,
            actorId: null,
            actorName: 'System',
            note: '15-day free trial started automatically',
            createdAt: now
          }
        ]
      });
      byUser.set(uid, doc);
    }

    const evaluated = evaluateSubscriptionState(doc, now);
    if (evaluated.isExpired && doc.status !== 'expired' && doc.status !== 'cancelled') {
      doc.status = 'expired';
      if (typeof doc.save === 'function') {
        await doc.save();
      }
    }
    results.set(uid, { doc, subscription: evaluated });
  }

  return results;
}

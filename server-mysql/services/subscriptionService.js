import { isDbConnected } from '../config/db.js';
import * as subsRepo from '../repositories/subscriptionsRepo.js';
import * as usersRepo from '../repositories/usersRepo.js';
import {
  TRIAL_DAYS,
  addDays,
  addDurationMonths,
  evaluateSubscriptionState,
  getPlanDurationOption,
  normalizeBillingCycle,
  normalizePlanTier
} from '../../shared/subscriptionPlans.js';
import { SUB_USER_ROLES } from '../../server/utils/authHelpers.js';

export function isSubscriptionStoreAvailable() {
  return isDbConnected();
}

export function isSubscriptionRequestStoreAvailable() {
  return isDbConnected();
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
    return { doc: null, subscription: buildFallbackTrialSnapshot(storeUserId, now) };
  }

  let doc = await subsRepo.findSubscriptionByUserId(storeUserId);
  if (!doc) {
    const trialEndsAt = addDays(now, TRIAL_DAYS);
    doc = await subsRepo.createSubscription({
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
      activatedBy: actorUser?.id || actorUser?._id || null,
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
          actorId: actorUser?.id || actorUser?._id || null,
          actorName: actorUser?.name || 'System',
          note,
          createdAt: now
        }
      ]
    });
  }

  return { doc, subscription: evaluateSubscriptionState(doc, now) };
}

export async function getOrCreateStoreSubscription(
  storeUserId,
  { storeOwner = null, now = new Date() } = {}
) {
  if (!storeUserId) {
    return { doc: null, subscription: buildFallbackTrialSnapshot(null, now) };
  }

  let owner = storeOwner;
  if (!owner && isDbConnected()) {
    owner = await usersRepo.findUserById(storeUserId);
  }
  if (owner?.role === 'superAdmin') {
    return {
      doc: null,
      subscription: evaluateSubscriptionState(null, now, { isPlatformAdmin: true })
    };
  }
  if (!isSubscriptionStoreAvailable()) {
    return { doc: null, subscription: buildFallbackTrialSnapshot(storeUserId, now) };
  }

  let doc = await subsRepo.findSubscriptionByUserId(storeUserId);
  if (!doc) {
    return initializeTrialSubscriptionForUser(storeUserId, { now });
  }

  const evaluated = evaluateSubscriptionState(doc, now);
  if (evaluated.isExpired && doc.status !== 'expired' && doc.status !== 'cancelled') {
    doc = await subsRepo.updateSubscription(doc.id, { status: 'expired' });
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

  const existing = await subsRepo.findSubscriptionByUserId(storeUserId);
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
    actorId: actorUser?.id || actorUser?._id || null,
    actorName: actorUser?.name || 'Super Admin',
    paymentReference: String(paymentReference || '').trim(),
    note: String(note || '').trim() || `Activated ${tier} (${durationOpt.label})`,
    createdAt: now
  };

  let doc;
  if (!existing) {
    doc = await subsRepo.createSubscription({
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
      activatedBy: actorUser?.id || actorUser?._id || null,
      activatedAt: now,
      paymentReference: historyEntry.paymentReference,
      notes: historyEntry.note,
      history: [historyEntry]
    });
  } else {
    doc = await subsRepo.updateSubscription(existing.id, {
      planTier: tier,
      billingCycle: cycle,
      priceInr: durationOpt.priceInr,
      status: 'active',
      startsAt,
      endsAt,
      activatedBy: actorUser?.id || actorUser?._id || null,
      activatedAt: now,
      ...(historyEntry.paymentReference ? { paymentReference: historyEntry.paymentReference } : {}),
      ...(note ? { notes: String(note).trim() } : {}),
      history: [...(Array.isArray(existing.history) ? existing.history : []), historyEntry]
    });
  }

  return { doc, subscription: evaluateSubscriptionState(doc, now) };
}

export async function extendTrialSubscription({
  storeUserId,
  extraDays = TRIAL_DAYS,
  actorUser = null,
  note = '',
  now = new Date()
}) {
  const days = Math.max(1, Math.min(365, Number(extraDays) || TRIAL_DAYS));
  const existing = await subsRepo.findSubscriptionByUserId(storeUserId);
  const baseDate = existing?.endsAt && new Date(existing.endsAt).getTime() > now.getTime()
    ? new Date(existing.endsAt)
    : now;
  const newEndsAt = addDays(baseDate, days);
  const historyEntry = {
    action: 'trial_extended',
    planTier: 'trial',
    billingCycle: 'trial_15d',
    priceInr: 0,
    startsAt: existing?.trialStartsAt || now,
    endsAt: newEndsAt,
    actorId: actorUser?.id || actorUser?._id || null,
    actorName: actorUser?.name || 'Super Admin',
    note: String(note || '').trim() || `Trial extended by ${days} days`,
    createdAt: now
  };

  let doc;
  if (!existing) {
    doc = await subsRepo.createSubscription({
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
      activatedBy: actorUser?.id || actorUser?._id || null,
      activatedAt: now,
      notes: historyEntry.note,
      history: [historyEntry]
    });
  } else {
    doc = await subsRepo.updateSubscription(existing.id, {
      planTier: 'trial',
      billingCycle: 'trial_15d',
      priceInr: 0,
      status: 'trial',
      trialEndsAt: newEndsAt,
      endsAt: newEndsAt,
      startsAt: existing.startsAt || now,
      trialStartsAt: existing.trialStartsAt || now,
      notes: historyEntry.note,
      history: [...(Array.isArray(existing.history) ? existing.history : []), historyEntry]
    });
  }

  return { doc, subscription: evaluateSubscriptionState(doc, now) };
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
  let doc = await subsRepo.findSubscriptionByUserId(storeUserId);
  if (!doc) {
    const initialized = await initializeTrialSubscriptionForUser(storeUserId, { actorUser, now });
    doc = initialized.doc;
  }
  const nextEndsAt = doc.endsAt && new Date(doc.endsAt).getTime() > now.getTime() ? now : doc.endsAt;
  const nextNotes = String(note || '').trim() || `Marked as ${status} by Super Admin`;
  doc = await subsRepo.updateSubscription(doc.id, {
    status,
    endsAt: nextEndsAt,
    notes: nextNotes,
    history: [
      ...(Array.isArray(doc.history) ? doc.history : []),
      {
        action: 'status_updated',
        planTier: doc.planTier,
        billingCycle: doc.billingCycle,
        priceInr: doc.priceInr,
        startsAt: doc.startsAt,
        endsAt: nextEndsAt,
        actorId: actorUser?.id || actorUser?._id || null,
        actorName: actorUser?.name || 'Super Admin',
        note: nextNotes,
        createdAt: now
      }
    ]
  });
  return { doc, subscription: evaluateSubscriptionState(doc, now) };
}

export async function countStoreSubUsers(storeUserId, { excludeUserId = null, activeOnly = false } = {}) {
  if (!storeUserId) return 0;
  const targetOwnerId = String(storeUserId);
  const allUsers = await usersRepo.listUsersByRoles(SUB_USER_ROLES);
  return allUsers.filter((u) => {
    if (excludeUserId && String(u.id) === String(excludeUserId)) return false;
    if (activeOnly && u.isActive === false) return false;
    const owner = u.ownerId ? String(u.ownerId) : (u.createdBy ? String(u.createdBy) : '');
    return owner === targetOwnerId;
  }).length;
}

export async function getStoreStaffCounts(ownerIds = []) {
  const ids = Array.from(new Set((ownerIds || []).map((id) => String(id || '').trim()).filter(Boolean)));
  const counts = new Map(ids.map((id) => [id, { active: 0, total: 0 }]));
  if (ids.length === 0) return counts;
  const idSet = new Set(ids);
  const allUsers = await usersRepo.listUsersByRoles(SUB_USER_ROLES);
  for (const u of allUsers) {
    const owner = u.ownerId ? String(u.ownerId) : (u.createdBy ? String(u.createdBy) : '');
    if (!idSet.has(owner)) continue;
    const entry = counts.get(owner);
    entry.total += 1;
    if (u.isActive !== false) entry.active += 1;
  }
  return counts;
}

export async function getStoreSubscriptionsForUsers(storeOwners = [], { now = new Date() } = {}) {
  const owners = Array.isArray(storeOwners) ? storeOwners.filter(Boolean) : [];
  const results = new Map();
  if (owners.length === 0) return results;

  const ids = owners.map((owner) => owner.id || owner._id).filter(Boolean).map(String);
  const available = isSubscriptionStoreAvailable();
  const docs = available && ids.length > 0 ? await subsRepo.findSubscriptionsByUserIds(ids) : [];
  const byUser = new Map(docs.map((doc) => [String(doc.userId), doc]));

  for (const owner of owners) {
    const uid = String(owner.id || owner._id || '');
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
      doc = await subsRepo.createSubscription({
        userId: uid,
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
      doc = await subsRepo.updateSubscription(doc.id, { status: 'expired' });
    }
    results.set(uid, { doc, subscription: evaluated });
  }

  return results;
}

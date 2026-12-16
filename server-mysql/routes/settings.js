import express from 'express';
import * as usersRepo from '../repositories/usersRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import * as cashBankRepo from '../repositories/cashBankRepo.js';
import * as rojgarRepo from '../repositories/rojgarRepo.js';
import {
  MAX_ATTACHMENTS_PER_PARENT,
  assertAttachmentParent,
  listAttachmentsForParent,
  sanitizeParentId,
  sanitizeParentType
} from '../services/attachmentService.js';
import { cacheGet, cacheSet, invalidateStoreCache, storeCacheKey } from '../lib/cache.js';
import { isValidId } from '../lib/ids.js';
import { pickAllowedFields, sendSafeError, validateImageLogoUrl } from '../lib/security.js';
import {
  ATTACHMENT_ROLES,
  EXPENSE_ROLES,
  ROJGAR_ROLES,
  authenticateToken,
  optionalAuth,
  requireRole
} from '../middleware/auth.js';
import { ALL_ROLES, STAFF_MANAGER_ROLES, getStoreUserId } from '../../server/utils/authHelpers.js';
import {
  createPresignedUpload,
  deleteS3Object,
  extractS3KeyFromRef,
  isS3Configured,
  resolveMediaReadUrl
} from '../../server/utils/s3Storage.js';
import { resolveDefaultBankAccount } from '../../shared/a4InvoiceTemplate.js';
import {
  MODULE_LABELS,
  getModuleForSetting,
  getPlanDefinition,
  getRequiredPlanForModule,
  isModuleUnlockedForSubscription,
  isSettingAllowedForSubscription
} from '../../shared/subscriptionPlans.js';

export const BRAND_DEFAULT_THEME_COLOR = '#022159';
export const LEGACY_DEFAULT_THEME_COLOR = '#18181b';
export const CURRENT_THEME_VERSION = 2;

const SETTINGS_CACHE_TTL_SECONDS = 300;

const SETTINGS_ALLOWED_FIELDS = [
  'storeName', 'tagline', 'businessType', 'businessCategory', 'logoUrl', 'email', 'gstin', 'pan', 'website', 'phone', 'address', 'upiVpa',
  'invoiceTerms', 'currency', 'printerPaperWidth', 'invoicePrefix', 'purchasePrefix', 'expensePrefix',
  'cashBankPrefix', 'journalPrefix', 'notePrefix', 'rojgarPrefix', 'autoReminderEnabled',
  'autoReminderDaysAfterDue', 'autoReminderCooldownDays', 'enableSerialTracking',
  'themeColor', 'themeMode', 'language'
];

const STORAGE_SCOPE_ACCESS = {
  attachment: { roles: ATTACHMENT_ROLES },
  worker_document: { roles: ROJGAR_ROLES, moduleKey: 'rojgar' },
  worker_photo: { roles: ROJGAR_ROLES, moduleKey: 'rojgar' },
  product_photo: { roles: ['superAdmin', 'admin', 'manager'] },
  store_logo: { roles: STAFF_MANAGER_ROLES },
  expense_receipt: { roles: EXPENSE_ROLES, moduleKey: 'expenses' }
};

async function resolveSettingsMediaUrls(settings) {
  if (!settings || !isS3Configured()) return settings;
  if (settings.logoUrl && String(settings.logoUrl).startsWith('s3://')) {
    return { ...settings, logoUrl: await resolveMediaReadUrl(settings.logoUrl) };
  }
  return settings;
}

async function ensureMigratedStoreSettings(settingsDoc) {
  if (!settingsDoc || Number(settingsDoc.themeVersion || 1) >= CURRENT_THEME_VERSION) {
    return settingsDoc;
  }
  const currentColor = String(settingsDoc.themeColor || '').trim().toLowerCase();
  const patch = { themeVersion: CURRENT_THEME_VERSION };
  if (!currentColor || currentColor === LEGACY_DEFAULT_THEME_COLOR) {
    patch.themeColor = BRAND_DEFAULT_THEME_COLOR;
  }
  return settingsRepo.upsertSettings(settingsDoc.userId, patch);
}

const router = express.Router();

router.get('/api/settings', optionalAuth, async (req, res) => {
  try {
    let settings = null;
    if (req.user) {
      const storeUserId = getStoreUserId(req.user);
      const settingsCacheKey = storeCacheKey(storeUserId, 'settings');
      const cachedSettings = await cacheGet(settingsCacheKey);
      if (cachedSettings && typeof cachedSettings === 'object') {
        return res.json({ success: true, settings: cachedSettings });
      }
      settings = await ensureMigratedStoreSettings(await settingsRepo.findSettingsByUserId(storeUserId));
      if (!settings) {
        const storeOwner = String(storeUserId) === String(req.user.id)
          ? req.user
          : await usersRepo.findUserById(storeUserId);
        settings = await settingsRepo.ensureSettingsRow(storeUserId, {
          storeName: '',
          tagline: '',
          businessType: '',
          businessCategory: '',
          logoUrl: '',
          phone: storeOwner?.phone || req.user.phone || '',
          address: '',
          printerPaperWidth: '58mm',
          invoicePrefix: 'INV',
          invoiceCounter: 1000,
          purchasePrefix: 'PUR',
          purchaseCounter: 1000,
          enableSerialTracking: false,
          themeColor: BRAND_DEFAULT_THEME_COLOR,
          themeVersion: CURRENT_THEME_VERSION,
          themeMode: 'light',
          language: 'en'
        });
      }
      const resolvedSettings = await resolveSettingsMediaUrls(settings);
      await cacheSet(settingsCacheKey, resolvedSettings, SETTINGS_CACHE_TTL_SECONDS);
      return res.json({ success: true, settings: resolvedSettings });
    }

    settings = {
      storeName: '',
      tagline: '',
      businessType: '',
      businessCategory: '',
      logoUrl: '',
      gstin: '',
      phone: '',
      address: '',
      upiVpa: '',
      currency: '₹',
      printerPaperWidth: '58mm',
      invoicePrefix: 'INV',
      invoiceCounter: 1000,
      purchasePrefix: 'PUR',
      purchaseCounter: 1000,
      enableSerialTracking: false,
      expensePrefix: 'EXP',
      expenseCounter: 1000,
      cashBankPrefix: 'CBT',
      cashBankCounter: 1000,
      journalPrefix: 'JV',
      journalCounter: 1000,
      notePrefix: 'ACN',
      noteCounter: 1000,
      rojgarPrefix: 'ROJ',
      rojgarCounter: 1000,
      themeColor: BRAND_DEFAULT_THEME_COLOR,
      themeVersion: CURRENT_THEME_VERSION,
      themeMode: 'light',
      language: 'en'
    };
    res.json({ success: true, settings });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.put('/api/settings', authenticateToken, requireRole(...STAFF_MANAGER_ROLES), async (req, res) => {
  try {
    const targetUserId = getStoreUserId(req.user);
    const updateData = pickAllowedFields(req.body, SETTINGS_ALLOWED_FIELDS);

    const disallowedSettingField = Object.keys(updateData).find(
      (field) => !isSettingAllowedForSubscription(field, req.subscription)
    );
    if (disallowedSettingField) {
      const mod = getModuleForSetting(disallowedSettingField);
      const requiredPlan = mod ? getRequiredPlanForModule(mod) : 'enterprise';
      const requiredPlanDef = getPlanDefinition(requiredPlan);
      return res.status(403).json({
        success: false,
        code: 'PLAN_UPGRADE_REQUIRED',
        module: mod,
        setting: disallowedSettingField,
        requiredPlan,
        message: `${MODULE_LABELS[mod] || 'This feature'} requires the ${requiredPlanDef.name} or higher.`,
        subscription: req.subscription
      });
    }

    if (updateData.logoUrl !== undefined) {
      const logoCheck = validateImageLogoUrl(updateData.logoUrl, {
        storeUserId: targetUserId,
        expectedFolder: 'logo'
      });
      if (!logoCheck.ok) {
        return res.status(400).json({ success: false, message: logoCheck.message });
      }
      updateData.logoUrl = logoCheck.value;
    }

    if (updateData.businessType !== undefined) {
      updateData.businessType = String(updateData.businessType || '').trim().slice(0, 120);
    }
    if (updateData.businessCategory !== undefined) {
      updateData.businessCategory = String(updateData.businessCategory || '').trim().slice(0, 120);
    }
    if (updateData.email !== undefined) {
      const cleanEmail = String(updateData.email || '').trim();
      if (cleanEmail && (cleanEmail.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))) {
        return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
      }
      updateData.email = cleanEmail;
    }
    if (updateData.pan !== undefined) {
      const cleanPan = String(updateData.pan || '').trim().toUpperCase();
      if (cleanPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
        return res.status(400).json({ success: false, message: 'PAN must be 10 characters (e.g. ABCDE1234F).' });
      }
      updateData.pan = cleanPan;
    }
    if (updateData.themeMode !== undefined && !['light', 'dark', 'system'].includes(updateData.themeMode)) {
      updateData.themeMode = 'light';
    }
    if (updateData.language !== undefined) {
      const normalizedLang = String(updateData.language || '').trim().toLowerCase();
      updateData.language = ['en', 'gu', 'hi'].includes(normalizedLang) ? normalizedLang : 'en';
    }
    if (updateData.themeColor !== undefined) {
      const trimmedColor = String(updateData.themeColor).trim().toLowerCase();
      if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmedColor)) {
        delete updateData.themeColor;
      } else {
        updateData.themeColor = trimmedColor;
      }
    }
    updateData.themeVersion = CURRENT_THEME_VERSION;

    let prevLogoS3Key = '';
    if (isS3Configured() && updateData.logoUrl !== undefined) {
      try {
        const existingSettings = await settingsRepo.findSettingsByUserId(targetUserId);
        if (existingSettings?.logoUrl && existingSettings.logoUrl !== updateData.logoUrl) {
          prevLogoS3Key = extractS3KeyFromRef(existingSettings.logoUrl);
        }
      } catch {
        prevLogoS3Key = '';
      }
    }

    const settings = await settingsRepo.upsertSettings(targetUserId, updateData);
    if (prevLogoS3Key) {
      await deleteS3Object(prevLogoS3Key);
    }
    await invalidateStoreCache(targetUserId, ['settings']);
    res.json({ success: true, settings: await resolveSettingsMediaUrls(settings) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Lightweight default company bank detail for A4 invoice printing (no balance exposure)
router.get('/api/billing/default-bank', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const accounts = await cashBankRepo.listFinancialAccountsByUser(storeUserId);
    const bankAccounts = (accounts || [])
      .filter((a) => a.accountType === 'BANK' && a.status !== 'INACTIVE')
      .sort((a, b) => {
        if (Boolean(b.isDefault) !== Boolean(a.isDefault)) return b.isDefault ? 1 : -1;
        return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
      });
    res.json({ success: true, bankDetail: resolveDefaultBankAccount(bankAccounts) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Presigned direct S3 upload URL generator
router.post('/api/storage/presign', authenticateToken, async (req, res) => {
  try {
    const scope = String(req.body?.scope || '').trim();
    const access = STORAGE_SCOPE_ACCESS[scope];
    if (!access) {
      return res.status(400).json({ success: false, message: 'Unsupported upload scope.' });
    }
    if (!access.roles.includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: 'Access denied: Insufficient permissions.' });
    }

    let moduleKey = access.moduleKey || null;
    const storeUserId = getStoreUserId(req.user);
    let cleanParentType = '';
    let cleanParentId = '';
    let cleanWorkerId = '';

    if (scope === 'attachment') {
      cleanParentType = sanitizeParentType(req.body?.parentType);
      moduleKey = cleanParentType === 'PURCHASE' ? 'purchases' : 'expenses';
      if (req.body?.parentId) {
        cleanParentId = sanitizeParentId(req.body.parentId);
        await assertAttachmentParent({
          userId: storeUserId,
          parentType: cleanParentType,
          parentId: cleanParentId
        });
        const existing = await listAttachmentsForParent({
          userId: storeUserId,
          parentType: cleanParentType,
          parentId: cleanParentId
        });
        if (existing.length >= MAX_ATTACHMENTS_PER_PARENT) {
          return res.status(400).json({
            success: false,
            message: `You can attach at most ${MAX_ATTACHMENTS_PER_PARENT} bill documents.`
          });
        }
      }
    }

    if (
      moduleKey &&
      req.subscription &&
      !req.subscription.isPlatformAdmin &&
      !isModuleUnlockedForSubscription(moduleKey, req.subscription)
    ) {
      const requiredPlan = getRequiredPlanForModule(moduleKey);
      const requiredPlanDef = getPlanDefinition(requiredPlan);
      return res.status(403).json({
        success: false,
        code: 'PLAN_UPGRADE_REQUIRED',
        module: moduleKey,
        requiredPlan,
        message: `${MODULE_LABELS[moduleKey] || 'This feature'} requires the ${requiredPlanDef.name} or higher.`,
        subscription: req.subscription
      });
    }

    if (scope === 'worker_document' && req.body?.workerId) {
      if (!isValidId(req.body.workerId)) {
        return res.status(404).json({ success: false, message: 'Worker not found' });
      }
      cleanWorkerId = String(req.body.workerId);
      const workerExists = await rojgarRepo.findRojgarWorkerById(cleanWorkerId, storeUserId);
      if (!workerExists) {
        return res.status(404).json({ success: false, message: 'Worker not found' });
      }
    }

    const result = await createPresignedUpload({
      storeUserId,
      scope,
      fileName: req.body?.fileName || 'file',
      mimeType: req.body?.mimeType || '',
      sizeBytes: req.body?.sizeBytes,
      parentType: cleanParentType,
      parentId: cleanParentId,
      workerId: cleanWorkerId
    });

    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

export default router;

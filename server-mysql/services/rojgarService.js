import { isDuplicateKeyError } from '../lib/errors.js';
import * as rojgarRepo from '../repositories/rojgarRepo.js';
import * as expensesRepo from '../repositories/expensesRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import { parseDateOrNow, round2 } from './dateHelper.js';
import { createExpenseForUser, ensureDefaultExpenseCategoriesForUser, updateExpenseForUser } from './expenseService.js';
import { MAX_ATTACHMENT_BYTES, validateAttachmentDataUrl, validateImageUrlOrDataUri } from '../../server/utils/security.js';
import {
  assertStoreKeyOwnership, createPresignedGetUrl, deleteS3Object, deleteS3Objects,
  extractS3KeyFromRef, isS3Configured, normalizeUploadMimeType, resolveMediaReadUrl
} from '../../server/utils/s3Storage.js';
import {
  ROJGAR_ATTENDANCE_STATUSES, ROJGAR_PAYMENT_MODES, ROJGAR_WAGE_TYPES,
  computeAttendanceWage, computeShiftHours, computeWorkerBalanceFromEntries, formatRojgarIsoDate
} from '../../shared/rojgarAutomation.js';

const ROJGAR_BANK_PAYMENT_MODES = new Set(['Bank Transfer', 'UPI', 'Card', 'Cheque']);
const WORKER_GENDERS = ['', 'MALE', 'FEMALE', 'OTHER'];
const WORKER_BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const WORKER_DOCUMENT_KINDS = ['AADHAAR', 'PAN', 'BANK', 'OTHER'];

function textField(raw, maxLength = 140) { return String(raw ?? '').trim().slice(0, maxLength); }
function upperField(raw, maxLength = 40) { return textField(raw, maxLength).toUpperCase(); }
function clampNumber(raw, min, max, fallback = 0, precision = 2) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const f = 10 ** precision;
  return Math.round(Math.max(min, Math.min(max, num)) * f) / f;
}
function normalizeRojgarTime(value) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!m) return '';
  const h = Number(m[1]), min = Number(m[2]);
  return h > 23 || min > 59 ? '' : `${String(h).padStart(2, '0')}:${m[2]}`;
}
function normalizeTime(raw, fallback) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(raw ?? '').trim());
  return m ? `${String(m[1]).padStart(2, '0')}:${m[2]}` : fallback;
}
function normalizePhoneField(rawPhone) {
  const val = String(rawPhone ?? '').trim();
  if (val && (val.length > 25 || !/^[\d+\s\-().]{6,25}$/.test(val))) throw new Error('Please provide a valid worker phone number');
  return val;
}
function normalizePaymentMode(rawMode) {
  const clean = String(rawMode || 'Cash').trim();
  return ROJGAR_PAYMENT_MODES.includes(clean) ? clean : 'Cash';
}
function buildPaymentAccountFields(data = {}, paymentMode = '') {
  if (!ROJGAR_BANK_PAYMENT_MODES.has(paymentMode)) return { accountId: '', accountName: '' };
  return {
    accountId: textField(data.accountId ?? data.paymentAccountId, 80),
    accountName: textField(data.accountName ?? data.paymentAccountName, 140)
  };
}
function normalizeOptionalDate(raw, label = 'date') {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const s = String(raw).trim();
  const parsed = new Date(s.includes('T') ? s : `${s}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Please provide a valid ${label}`);
  return parsed;
}
function normalizeEmployeeCode(raw) {
  const val = upperField(raw, 30);
  if (!val) return '';
  if (!/^[A-Z0-9][A-Z0-9\-_/]{0,29}$/.test(val)) {
    throw new Error('Employee code may contain letters, numbers, hyphen, underscore or slash (max 30 characters)');
  }
  return val;
}
function normalizePan(raw) {
  const val = upperField(raw, 10);
  if (val && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(val)) throw new Error('PAN number must be in the format ABCDE1234F');
  return val;
}
function normalizeAadhaar(raw) {
  const val = String(raw ?? '').replace(/[\s-]/g, '');
  if (val && !/^\d{12}$/.test(val)) throw new Error('Aadhaar number must contain exactly 12 digits');
  return val;
}
function normalizeUan(raw) {
  const val = String(raw ?? '').replace(/[\s-]/g, '');
  if (val && !/^\d{12}$/.test(val)) throw new Error('UAN number must contain exactly 12 digits');
  return val;
}
function normalizeIfsc(raw) {
  const val = String(raw ?? '').replace(/[\s-]+/g, '').toUpperCase();
  if (val && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(val)) throw new Error(`IFSC code "${val}" is not valid. It must be 11 characters like SBIN0001234`);
  return val;
}
function normalizeBankAccount(raw) {
  const val = String(raw ?? '').replace(/\s/g, '');
  if (val && !/^\d{6,30}$/.test(val)) throw new Error('Bank account number must contain 6 to 30 digits');
  return val;
}
function normalizePhotoUrl(raw, storeUserId = '') {
  if (raw === undefined) return undefined;
  const val = String(raw ?? '').trim();
  if (!val) return '';
  if (val.startsWith('data:')) {
    const check = validateAttachmentDataUrl(val, { allowPdf: false, maxBytes: 512 * 1024, label: 'Worker photo' });
    if (!check.ok) throw new Error(check.message);
    return check.value;
  }
  const urlCheck = validateImageUrlOrDataUri(val, { maxLength: 512 * 1024, label: 'Worker photo', storeUserId, expectedFolder: 'worker-photos' });
  if (!urlCheck.ok) throw new Error(urlCheck.message);
  return urlCheck.value;
}
function isDisbursementKind(entryKind) { return entryKind === 'PAYOUT' || entryKind === 'ADVANCE'; }

export async function getNextRojgarNumber(userId) {
  const { prefix, counter } = await settingsRepo.nextCounter(userId, 'rojgarCounter');
  return `${prefix}-${counter}`;
}

async function getNextEmployeeCode(userId) {
  const { prefix, counter } = await settingsRepo.nextCounter(userId, 'employeeCounter');
  const seq = counter > 1000 ? counter : 1000 + Math.max(counter, 1);
  return `${prefix}-${seq}`;
}

async function assertEmployeeCodeAvailable({ userId, employeeCode, excludeWorkerId = '' }) {
  if (!employeeCode) return;
  const existing = await rojgarRepo.findRojgarWorkerByCode(userId, employeeCode, { excludeId: excludeWorkerId || null });
  if (existing) throw new Error(`Employee code "${employeeCode}" is already assigned to another worker.`);
}

export async function recalculateWorkerBalance(workerId, userId) {
  const wid = String(workerId || '');
  if (!wid || !userId) return 0;
  const entries = (await rojgarRepo.listRojgarEntriesByUser(userId, { workerId: wid }))
    .sort((a, b) => new Date(a.date) - new Date(b.date) || new Date(a.createdAt) - new Date(b.createdAt));
  const stats = computeWorkerBalanceFromEntries(entries);
  const latest = entries[entries.length - 1];
  await rojgarRepo.updateRojgarWorker(wid, userId, {
    balance: stats.balance,
    ...(latest?.date ? { lastTransactionDate: latest.date } : {})
  });
  return stats.balance;
}

function buildWorkerProfile(data = {}, storeUserId = '') {
  const salaryPaymentMode = normalizePaymentMode(data.salaryPaymentMode);
  const salaryAccount = ROJGAR_BANK_PAYMENT_MODES.has(salaryPaymentMode)
    ? { salaryAccountId: textField(data.salaryAccountId, 80), salaryAccountName: textField(data.salaryAccountName, 140) }
    : { salaryAccountId: '', salaryAccountName: '' };
  const wageTypeRaw = String(data.wageType || 'DAILY').toUpperCase();
  const genderRaw = String(data.gender ?? '').trim().toUpperCase();
  const bloodRaw = String(data.bloodGroup ?? '').trim().toUpperCase();
  return {
    phone: normalizePhoneField(data.phone),
    roleTitle: textField(data.roleTitle || 'Helper', 80) || 'Helper',
    department: textField(data.department, 80),
    gender: WORKER_GENDERS.includes(genderRaw) ? genderRaw : '',
    bloodGroup: WORKER_BLOOD_GROUPS.includes(bloodRaw) ? bloodRaw : '',
    birthDate: normalizeOptionalDate(data.birthDate, 'birth date') ?? null,
    anniversaryDate: normalizeOptionalDate(data.anniversaryDate, 'anniversary date') ?? null,
    address: textField(data.address, 300),
    photoUrl: normalizePhotoUrl(data.photoUrl, storeUserId) ?? '',
    isConsultant: Boolean(data.isConsultant),
    wageType: ROJGAR_WAGE_TYPES.includes(wageTypeRaw) ? wageTypeRaw : 'DAILY',
    wageRate: Math.max(0, round2(data.wageRate || 0)),
    monthlyWorkingDays: Math.max(1, Math.min(31, Number(data.monthlyWorkingDays) || 30)),
    salaryPaymentMode,
    ...salaryAccount,
    shiftName: textField(data.shiftName || 'General', 60) || 'General',
    shiftInTime: normalizeTime(data.shiftInTime, '09:00'),
    shiftOutTime: normalizeTime(data.shiftOutTime, '18:00'),
    noAttendanceCheck: Boolean(data.noAttendanceCheck),
    allowedLateMinutes: Math.round(clampNumber(data.allowedLateMinutes, 0, 240, 0, 0)),
    allowedEarlyMinutes: Math.round(clampNumber(data.allowedEarlyMinutes, 0, 240, 0, 0)),
    panNo: normalizePan(data.panNo),
    aadhaarNo: normalizeAadhaar(data.aadhaarNo),
    uanNo: normalizeUan(data.uanNo),
    pfNo: upperField(data.pfNo, 30),
    esicNo: upperField(data.esicNo, 30),
    pfJoiningDate: normalizeOptionalDate(data.pfJoiningDate, 'PF joining date') ?? null,
    bankName: textField(data.bankName, 80),
    bankAccountHolder: textField(data.bankAccountHolder, 80),
    bankAccountNumber: normalizeBankAccount(data.bankAccountNumber),
    bankIfsc: normalizeIfsc(data.bankIfsc),
    bankBranch: textField(data.bankBranch, 80),
    ptEnabled: Boolean(data.ptEnabled),
    ptAmount: clampNumber(data.ptAmount, 0, 1000000, 200),
    pfEnabled: Boolean(data.pfEnabled),
    pfPercent: clampNumber(data.pfPercent, 0, 100, 12),
    pfWageCeiling: clampNumber(data.pfWageCeiling, 0, 1000000, 15000),
    tdsEnabled: Boolean(data.tdsEnabled),
    tdsPercent: clampNumber(data.tdsPercent, 0, 100, 0),
    esicEnabled: Boolean(data.esicEnabled),
    esicPercent: clampNumber(data.esicPercent, 0, 100, 0.75),
    esicWageCeiling: clampNumber(data.esicWageCeiling, 0, 1000000, 21000),
    loanEnabled: Boolean(data.loanEnabled),
    loanInstallment: clampNumber(data.loanInstallment, 0, 1000000, 0)
  };
}

async function syncLinkedExpenseForEntry({ entry, worker, storeUserId, syncToBooks, createdByName = '' }) {
  const canSync = Boolean(syncToBooks) && isDisbursementKind(entry.entryKind) && round2(entry.amount) > 0;
  if (!canSync) {
    if (entry.linkedExpenseId) {
      await expensesRepo.deleteExpenseById(entry.linkedExpenseId, storeUserId).catch(() => {});
      entry.linkedExpenseId = '';
      entry.linkedExpenseNumber = '';
    }
    entry.syncToBooks = false;
    return entry;
  }

  await ensureDefaultExpenseCategoriesForUser(storeUserId);
  const titlePrefix = entry.entryKind === 'ADVANCE' ? 'Upad / Advance' : 'Rojgar Payout';
  const payload = {
    title: `${titlePrefix}: ${worker.name}`,
    categoryName: 'Staff Salaries & Wages',
    vendorName: worker.name,
    date: entry.date,
    amount: entry.amount,
    gstRate: 0,
    isTaxInclusive: false,
    paymentMode: normalizePaymentMode(entry.paymentMode),
    accountId: entry.accountId || '',
    accountName: entry.accountName || '',
    paymentStatus: 'PAID',
    referenceNumber: entry.referenceNumber || entry.entryNumber || '',
    tags: ['rojgar', entry.entryKind.toLowerCase()],
    notes: entry.note || `Synced from Rojgar (${entry.entryNumber || entry.entryKind})`
  };

  let linked = null;
  if (entry.linkedExpenseId) {
    const existingExp = await expensesRepo.findExpenseById(entry.linkedExpenseId, storeUserId);
    if (existingExp) linked = await updateExpenseForUser({ expense: existingExp, targetUserId: storeUserId, data: payload });
  }
  if (!linked) linked = await createExpenseForUser({ targetUserId: storeUserId, data: payload, createdByName });

  entry.syncToBooks = true;
  entry.linkedExpenseId = String(linked.id || '');
  entry.linkedExpenseNumber = linked.expenseNumber || '';
  return entry;
}

export async function createRojgarWorkerForUser({ targetUserId, data = {} }) {
  const name = String(data.name || '').trim();
  if (!name || name.length > 140) throw new Error('Worker name is required (max 140 characters)');
  const requestedCode = normalizeEmployeeCode(data.employeeCode);
  await assertEmployeeCodeAvailable({ userId: targetUserId, employeeCode: requestedCode });
  const employeeCode = requestedCode || (await getNextEmployeeCode(targetUserId));
  const profile = buildWorkerProfile(data, targetUserId);
  const openingBalance = round2(data.openingBalance || 0);
  const joiningDate = parseDateOrNow(data.joiningDate);

  let worker;
  try {
    worker = await rojgarRepo.createRojgarWorker({
      userId: targetUserId, employeeCode, name, ...profile,
      joiningDate, openingBalance, balance: openingBalance,
      status: data.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      notes: String(data.notes || '').trim(), lastTransactionDate: joiningDate
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new Error(`Employee code "${employeeCode}" is already assigned to another worker.`);
    throw err;
  }

  if (Math.abs(openingBalance) > 0.001) {
    await rojgarRepo.createRojgarEntry({
      userId: targetUserId, workerId: worker.id, workerName: worker.name, entryNumber: 'OPENING',
      date: joiningDate, dateKey: formatRojgarIsoDate(joiningDate), entryKind: 'OPENING',
      type: openingBalance > 0 ? 'CREDIT' : 'DEBIT', amount: Math.abs(openingBalance),
      note: openingBalance > 0 ? 'Opening payable balance' : 'Opening advance (Upad) balance'
    });
    await recalculateWorkerBalance(worker.id, targetUserId);
  }
  return (await rojgarRepo.findRojgarWorkerById(worker.id, targetUserId)) || worker;
}

export async function updateRojgarWorkerForUser({ worker, targetUserId, data = {} }) {
  const wid = String(worker.id);
  const patch = {};
  if (data.name !== undefined) {
    const clean = String(data.name || '').trim();
    if (!clean || clean.length > 140) throw new Error('Worker name is required (max 140 characters)');
    patch.name = clean;
  }
  if (data.employeeCode !== undefined) {
    const code = normalizeEmployeeCode(data.employeeCode);
    if (code && code !== String(worker.employeeCode || '')) {
      await assertEmployeeCodeAvailable({ userId: targetUserId, employeeCode: code, excludeWorkerId: wid });
    }
    patch.employeeCode = code || worker.employeeCode || (await getNextEmployeeCode(targetUserId));
  }

  const merged = buildWorkerProfile({ ...worker, ...data }, targetUserId);
  const profileKeys = [
    'department', 'gender', 'bloodGroup', 'address', 'isConsultant', 'salaryPaymentMode', 'salaryAccountId',
    'salaryAccountName', 'shiftName', 'shiftInTime', 'shiftOutTime', 'noAttendanceCheck', 'allowedLateMinutes',
    'allowedEarlyMinutes', 'panNo', 'aadhaarNo', 'uanNo', 'pfNo', 'esicNo', 'bankName', 'bankAccountHolder',
    'bankAccountNumber', 'bankIfsc', 'bankBranch', 'ptEnabled', 'ptAmount', 'pfEnabled', 'pfPercent',
    'pfWageCeiling', 'tdsEnabled', 'tdsPercent', 'esicEnabled', 'esicPercent', 'esicWageCeiling', 'loanEnabled', 'loanInstallment'
  ];
  for (const key of profileKeys) {
    if (data[key] !== undefined) patch[key] = merged[key];
  }
  if (data.salaryPaymentMode !== undefined && !ROJGAR_BANK_PAYMENT_MODES.has(merged.salaryPaymentMode)) {
    patch.salaryAccountId = '';
    patch.salaryAccountName = '';
  }
  if (data.phone !== undefined) patch.phone = normalizePhoneField(data.phone);
  if (data.roleTitle !== undefined) patch.roleTitle = String(data.roleTitle || 'Helper').trim().slice(0, 80) || 'Helper';
  if (data.wageType !== undefined) patch.wageType = ROJGAR_WAGE_TYPES.includes(String(data.wageType).toUpperCase()) ? String(data.wageType).toUpperCase() : worker.wageType;
  if (data.wageRate !== undefined) patch.wageRate = Math.max(0, round2(data.wageRate));
  if (data.monthlyWorkingDays !== undefined) patch.monthlyWorkingDays = Math.max(1, Math.min(31, Number(data.monthlyWorkingDays) || 30));
  if (data.birthDate !== undefined) patch.birthDate = normalizeOptionalDate(data.birthDate, 'birth date');
  if (data.anniversaryDate !== undefined) patch.anniversaryDate = normalizeOptionalDate(data.anniversaryDate, 'anniversary date');
  if (data.pfJoiningDate !== undefined) patch.pfJoiningDate = normalizeOptionalDate(data.pfJoiningDate, 'PF joining date');
  if (data.joiningDate !== undefined) patch.joiningDate = parseDateOrNow(data.joiningDate);
  if (data.status !== undefined) patch.status = data.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  if (data.notes !== undefined) patch.notes = String(data.notes || '').trim();

  let prevPhotoS3Key = '';
  if (data.photoUrl !== undefined) {
    const nextPhoto = normalizePhotoUrl(data.photoUrl, targetUserId);
    if (nextPhoto !== undefined) {
      if (isS3Configured() && worker.photoUrl && nextPhoto !== worker.photoUrl) prevPhotoS3Key = extractS3KeyFromRef(worker.photoUrl);
      patch.photoUrl = nextPhoto;
    }
  }
  const openingChanged = data.openingBalance !== undefined;
  if (openingChanged) patch.openingBalance = round2(data.openingBalance || 0);

  let updated;
  try {
    updated = await rojgarRepo.updateRojgarWorker(wid, targetUserId, patch);
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new Error(`Employee code "${patch.employeeCode}" is already assigned to another worker.`);
    throw err;
  }

  if (prevPhotoS3Key) await deleteS3Object(prevPhotoS3Key);
  if (data.name !== undefined) await rojgarRepo.updateRojgarWorkerNameOnEntries(targetUserId, wid, updated.name);
  if (openingChanged) {
    const existingOpening = await rojgarRepo.findRojgarOpeningEntry(targetUserId, wid);
    if (Math.abs(updated.openingBalance) <= 0.001) {
      if (existingOpening) await rojgarRepo.deleteRojgarEntryById(existingOpening.id, targetUserId);
    } else if (existingOpening) {
      await rojgarRepo.updateRojgarEntry(existingOpening.id, targetUserId, {
        type: updated.openingBalance > 0 ? 'CREDIT' : 'DEBIT',
        amount: Math.abs(updated.openingBalance),
        workerName: updated.name,
        note: updated.openingBalance > 0 ? 'Opening payable balance' : 'Opening advance (Upad) balance'
      });
    } else {
      const openingDate = updated.joiningDate || new Date();
      await rojgarRepo.createRojgarEntry({
        userId: targetUserId, workerId: wid, workerName: updated.name, entryNumber: 'OPENING',
        date: openingDate, dateKey: formatRojgarIsoDate(openingDate), entryKind: 'OPENING',
        type: updated.openingBalance > 0 ? 'CREDIT' : 'DEBIT', amount: Math.abs(updated.openingBalance),
        note: updated.openingBalance > 0 ? 'Opening payable balance' : 'Opening advance (Upad) balance'
      });
    }
  }

  await recalculateWorkerBalance(wid, targetUserId);
  return (await rojgarRepo.findRojgarWorkerById(wid, targetUserId)) || updated;
}

export async function deleteRojgarWorkerForUser({ worker, targetUserId }) {
  const wid = String(worker.id);
  const entries = await rojgarRepo.listRojgarEntriesByUser(targetUserId, { workerId: wid });
  if (entries.length > 0) {
    const att = entries.filter((e) => e.entryKind === 'ATTENDANCE').length;
    const sal = entries.filter((e) => ['PAYOUT', 'ADVANCE', 'BONUS', 'DEDUCTION'].includes(e.entryKind)).length;
    const open = entries.filter((e) => e.entryKind === 'OPENING').length;
    const parts = [];
    if (att > 0) parts.push(`${att} attendance record(s)`);
    if (sal > 0) parts.push(`${sal} salary/transaction record(s)`);
    if (open > 0) parts.push(`${open} opening balance record(s)`);
    throw new Error(`Cannot delete ${worker.name}. ${parts.join(', ')} exist. Delete those ledger records first, or mark the worker inactive instead.`);
  }
  const removedDocs = await rojgarRepo.deleteRojgarWorkerDocumentsByWorker(targetUserId, wid);
  await rojgarRepo.deleteRojgarWorkerById(wid, targetUserId);
  if (isS3Configured()) {
    const keys = [extractS3KeyFromRef(worker?.photoUrl), ...removedDocs.map((d) => d?.s3Key)].filter(Boolean);
    if (keys.length > 0) await deleteS3Objects(keys);
  }
  return { deletedWorkerId: wid, deletedEntries: 0 };
}

export async function listRojgarWorkerDocuments({ userId, workerId }) {
  const docs = await rojgarRepo.listRojgarWorkerDocuments(userId, workerId);
  return docs.map(({ dataUrl: _d, s3Key: _s, ...meta }) => meta);
}

export async function addRojgarWorkerDocument({ userId, workerId, data = {} }) {
  const kind = WORKER_DOCUMENT_KINDS.includes(String(data.kind || '').toUpperCase()) ? String(data.kind).toUpperCase() : 'OTHER';
  const label = kind === 'OTHER' ? 'Document' : `${kind} document`;
  const s3KeyRaw = String(data.s3Key || '').trim();
  if (s3KeyRaw) {
    const verifiedKey = assertStoreKeyOwnership(s3KeyRaw, userId, { expectedFolder: 'worker-docs' });
    const mimeType = normalizeUploadMimeType(data.mimeType, { allowPdf: true });
    if (!mimeType) throw new Error(`${label} must be a PNG, JPG, WebP, GIF image or PDF file.`);
    const size = Number(data.size);
    if (!Number.isFinite(size) || size <= 0) throw new Error(`${label} size must be a positive number.`);
    if (size > MAX_ATTACHMENT_BYTES) {
      throw new Error(`${label} exceeds the maximum allowed size of ${Math.round((MAX_ATTACHMENT_BYTES / (1024 * 1024)) * 10) / 10} MB.`);
    }
    return rojgarRepo.createRojgarWorkerDocument({
      userId, workerId: String(workerId), kind, name: textField(data.name, 100) || kind,
      fileName: textField(data.fileName, 160), mimeType, dataUrl: '', s3Key: verifiedKey, storageProvider: 's3', size
    });
  }
  const check = validateAttachmentDataUrl(data.dataUrl, { label });
  if (!check.ok) throw new Error(check.message);
  return rojgarRepo.createRojgarWorkerDocument({
    userId, workerId: String(workerId), kind, name: textField(data.name, 100) || kind,
    fileName: textField(data.fileName, 160), mimeType: check.mimeType, dataUrl: check.value, s3Key: '', storageProvider: 'inline', size: check.size
  });
}

export async function resolveWorkerMediaUrls(worker) {
  const obj = { ...worker };
  if (obj.photoUrl && String(obj.photoUrl).startsWith('s3://')) {
    obj.photoUrl = await resolveMediaReadUrl(obj.photoUrl, { allowPublicCdn: false });
  }
  return obj;
}

export async function resolveWorkerDocumentAccessPayload(document) {
  const obj = { ...document };
  const s3Key = String(obj.s3Key || '').trim();
  delete obj.s3Key;
  if (s3Key && isS3Configured()) {
    obj.url = await createPresignedGetUrl(s3Key, {
      inlineFileName: obj.fileName || obj.name || 'document',
      contentType: obj.mimeType || ''
    });
  }
  return obj;
}

export async function deleteRojgarWorkerDocument({ document, userId }) {
  await rojgarRepo.deleteRojgarWorkerDocumentById(document.id, userId, document.workerId);
  if (document?.s3Key) await deleteS3Object(document.s3Key);
  return { deletedId: String(document.id) };
}

export async function markAttendanceForUser({ targetUserId, dateInput, records = [], createdByName = '' }) {
  const dateObj = parseDateOrNow(dateInput);
  const dateKey = formatRojgarIsoDate(dateInput || dateObj);
  if (!dateKey) throw new Error('Valid attendance date is required');
  if (!Array.isArray(records) || records.length === 0) throw new Error('At least one attendance record is required');

  const savedEntries = [];
  const touchedWorkerIds = new Set();
  const skippedWorkerIds = [];

  for (const rec of records) {
    const wid = String(rec.workerId || '').trim();
    if (!wid) continue;
    const worker = await rojgarRepo.findRojgarWorkerById(wid, targetUserId);
    if (!worker) throw new Error('Worker not found in your store');
    if (worker.noAttendanceCheck) throw new Error(`Attendance check is disabled for ${worker.name}`);
    const joiningDateKey = worker.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : '';
    if (joiningDateKey && dateKey < joiningDateKey) { skippedWorkerIds.push(wid); continue; }

    const statusRaw = String(rec.attendanceStatus || '').toUpperCase();
    const status = ROJGAR_ATTENDANCE_STATUSES.includes(statusRaw) ? statusRaw : 'PRESENT';
    const inTime = normalizeRojgarTime(rec.inTime);
    const outTime = normalizeRojgarTime(rec.outTime);
    const hoursFromTimes = inTime && outTime ? computeShiftHours(inTime, outTime) : 0;
    const requestedWorkedHours = Number(rec.workedHours) > 0 ? Number(rec.workedHours) : hoursFromTimes;

    const wage = computeAttendanceWage({
      wageType: worker.wageType, wageRate: worker.wageRate, monthlyWorkingDays: worker.monthlyWorkingDays,
      attendanceStatus: status, overtimeHours: rec.overtimeHours, overtimeAmount: rec.overtimeAmount,
      workedHours: requestedWorkedHours, shiftHours: computeShiftHours(worker.shiftInTime, worker.shiftOutTime)
    });
    const workedHoursOnEntry = wage.attendanceStatus === 'ABSENT' || wage.attendanceStatus === 'LEAVE'
      ? 0
      : round2(wage.workedHours || requestedWorkedHours || 0);

    const existing = await rojgarRepo.findRojgarAttendanceByDateKey(targetUserId, wid, dateKey);
    if (existing) {
      savedEntries.push(await rojgarRepo.updateRojgarEntry(existing.id, targetUserId, {
        workerName: worker.name, date: dateObj, attendanceStatus: wage.attendanceStatus, baseWage: wage.baseWage,
        ...(rec.inTime !== undefined ? { inTime } : {}),
        ...(rec.outTime !== undefined ? { outTime } : {}),
        workedHours: workedHoursOnEntry, overtimeHours: wage.overtimeHours, overtimeAmount: wage.overtimeAmount,
        amount: wage.totalEarned, note: String(rec.note ?? existing.note ?? '').trim()
      }));
    } else {
      const entryNumber = await getNextRojgarNumber(targetUserId);
      savedEntries.push(await rojgarRepo.createRojgarEntry({
        userId: targetUserId, workerId: wid, workerName: worker.name, entryNumber, date: dateObj, dateKey,
        entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: wage.attendanceStatus, baseWage: wage.baseWage,
        inTime, outTime, workedHours: workedHoursOnEntry, overtimeHours: wage.overtimeHours, overtimeAmount: wage.overtimeAmount,
        amount: wage.totalEarned, note: String(rec.note || '').trim(), createdByName
      }));
    }
    touchedWorkerIds.add(wid);
  }

  for (const wid of touchedWorkerIds) await recalculateWorkerBalance(wid, targetUserId);
  if (savedEntries.length === 0 && skippedWorkerIds.length > 0) throw new Error('Attendance cannot be marked before the joining date');
  return { dateKey, count: savedEntries.length, entries: savedEntries, skippedWorkerIds };
}

export async function createRojgarTransactionForUser({ targetUserId, data = {}, createdByName = '' }) {
  const wid = String(data.workerId || '').trim();
  if (!wid) throw new Error('Worker selection is required');
  const worker = await rojgarRepo.findRojgarWorkerById(wid, targetUserId);
  if (!worker) throw new Error('Worker not found in your store');

  const entryKind = String(data.entryKind || 'PAYOUT').toUpperCase();
  if (!['PAYOUT', 'ADVANCE', 'BONUS', 'DEDUCTION'].includes(entryKind)) {
    throw new Error('Entry kind must be PAYOUT, ADVANCE, BONUS, or DEDUCTION');
  }
  const amount = round2(data.amount);
  if (amount <= 0) throw new Error('Amount must be greater than 0');

  const entryDate = parseDateOrNow(data.date);
  const entryNumber = String(data.entryNumber || '').trim() || (await getNextRojgarNumber(targetUserId));
  const paymentMode = isDisbursementKind(entryKind) ? normalizePaymentMode(data.paymentMode) : '';
  const paymentAccount = buildPaymentAccountFields(data, paymentMode);

  const draftEntry = {
    userId: targetUserId, workerId: worker.id, workerName: worker.name, entryNumber,
    date: entryDate, dateKey: formatRojgarIsoDate(data.date || entryDate), entryKind,
    type: entryKind === 'BONUS' ? 'CREDIT' : 'DEBIT', amount, paymentMode, ...paymentAccount,
    referenceNumber: String(data.referenceNumber || '').trim(), syncToBooks: false,
    linkedExpenseId: '', linkedExpenseNumber: '', note: String(data.note || '').trim(),
    createdByName: String(createdByName || '').trim()
  };
  const shouldSync = data.syncToBooks !== undefined ? Boolean(data.syncToBooks) : isDisbursementKind(entryKind);
  await syncLinkedExpenseForEntry({ entry: draftEntry, worker, storeUserId: targetUserId, syncToBooks: shouldSync, createdByName });
  const entry = await rojgarRepo.createRojgarEntry(draftEntry);
  const balance = await recalculateWorkerBalance(worker.id, targetUserId);
  return { entry, balance };
}

export async function updateRojgarEntryForUser({ entry, targetUserId, data = {}, createdByName = '' }) {
  const worker = await rojgarRepo.findRojgarWorkerById(entry.workerId, targetUserId);
  if (!worker) throw new Error('Worker not found for this entry');
  if (entry.entryKind === 'OPENING') throw new Error('Edit opening balance from the worker profile');

  if (entry.entryKind === 'ATTENDANCE') {
    const nextDate = data.date !== undefined ? parseDateOrNow(data.date) : entry.date;
    const nextDateKey = data.date !== undefined ? formatRojgarIsoDate(data.date || nextDate) : entry.dateKey;
    const joiningDateKey = worker.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : '';
    if (joiningDateKey && nextDateKey < joiningDateKey) throw new Error('Attendance cannot be marked before the joining date');

    const statusRaw = data.attendanceStatus !== undefined ? String(data.attendanceStatus).toUpperCase() : '';
    const nextStatus = ROJGAR_ATTENDANCE_STATUSES.includes(statusRaw) ? statusRaw : (entry.attendanceStatus || 'PRESENT');
    const nextInTime = data.inTime !== undefined ? normalizeRojgarTime(data.inTime) : (entry.inTime || '');
    const nextOutTime = data.outTime !== undefined ? normalizeRojgarTime(data.outTime) : (entry.outTime || '');
    const hoursFromTimes = nextInTime && nextOutTime ? computeShiftHours(nextInTime, nextOutTime) : 0;
    const nextWorkedHours = data.workedHours !== undefined && Number(data.workedHours) > 0
      ? Number(data.workedHours)
      : hoursFromTimes || (data.workedHours !== undefined ? 0 : entry.workedHours);
    const wage = computeAttendanceWage({
      wageType: worker.wageType, wageRate: worker.wageRate, monthlyWorkingDays: worker.monthlyWorkingDays,
      attendanceStatus: nextStatus,
      overtimeHours: data.overtimeHours !== undefined ? data.overtimeHours : entry.overtimeHours,
      overtimeAmount: data.overtimeAmount !== undefined ? data.overtimeAmount : entry.overtimeAmount,
      workedHours: nextWorkedHours, shiftHours: computeShiftHours(worker.shiftInTime, worker.shiftOutTime)
    });
    const updated = await rojgarRepo.updateRojgarEntry(entry.id, targetUserId, {
      date: nextDate, dateKey: nextDateKey, attendanceStatus: wage.attendanceStatus, baseWage: wage.baseWage,
      inTime: nextInTime, outTime: nextOutTime,
      workedHours: wage.attendanceStatus === 'ABSENT' || wage.attendanceStatus === 'LEAVE' ? 0 : round2(wage.workedHours || nextWorkedHours || 0),
      overtimeHours: wage.overtimeHours, overtimeAmount: wage.overtimeAmount, amount: wage.totalEarned,
      ...(data.note !== undefined ? { note: String(data.note || '').trim() } : {})
    });
    return { entry: updated, balance: await recalculateWorkerBalance(worker.id, targetUserId) };
  }

  const working = { ...entry };
  if (data.entryKind !== undefined) {
    const nextKind = String(data.entryKind).toUpperCase();
    if (['PAYOUT', 'ADVANCE', 'BONUS', 'DEDUCTION'].includes(nextKind)) {
      working.entryKind = nextKind;
      working.type = nextKind === 'BONUS' ? 'CREDIT' : 'DEBIT';
    }
  }
  if (data.amount !== undefined) {
    const amt = round2(data.amount);
    if (amt <= 0) throw new Error('Amount must be greater than 0');
    working.amount = amt;
  }
  if (data.date !== undefined) {
    working.date = parseDateOrNow(data.date);
    working.dateKey = formatRojgarIsoDate(data.date || working.date);
  }
  if (data.paymentMode !== undefined) {
    working.paymentMode = isDisbursementKind(working.entryKind) ? normalizePaymentMode(data.paymentMode) : '';
  }
  if (data.paymentMode !== undefined || ['accountId', 'accountName', 'paymentAccountId', 'paymentAccountName'].some((k) => data[k] !== undefined)) {
    const nextAcc = buildPaymentAccountFields(data, working.paymentMode);
    working.accountId = nextAcc.accountId;
    working.accountName = nextAcc.accountName;
  }
  if (!isDisbursementKind(working.entryKind)) { working.accountId = ''; working.accountName = ''; }
  if (data.referenceNumber !== undefined) working.referenceNumber = String(data.referenceNumber || '').trim();
  if (data.note !== undefined) working.note = String(data.note || '').trim();

  const nextSync = data.syncToBooks !== undefined ? Boolean(data.syncToBooks) : Boolean(entry.syncToBooks);
  await syncLinkedExpenseForEntry({ entry: working, worker, storeUserId: targetUserId, syncToBooks: nextSync, createdByName });
  const updated = await rojgarRepo.updateRojgarEntry(entry.id, targetUserId, working);
  return { entry: updated, balance: await recalculateWorkerBalance(worker.id, targetUserId) };
}

export async function deleteRojgarEntryForUser({ entry, targetUserId }) {
  if (entry.entryKind === 'OPENING') throw new Error('Opening balance cannot be deleted directly; update it on the worker profile');
  if (entry.linkedExpenseId) await expensesRepo.deleteExpenseById(entry.linkedExpenseId, targetUserId).catch(() => {});
  const wid = String(entry.workerId || '');
  await rojgarRepo.deleteRojgarEntryById(entry.id, targetUserId);
  return { deletedId: String(entry.id), workerId: wid, balance: await recalculateWorkerBalance(wid, targetUserId) };
}

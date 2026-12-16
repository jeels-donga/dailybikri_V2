import RojgarWorker from '../models/RojgarWorker.js';
import RojgarEntry from '../models/RojgarEntry.js';
import RojgarWorkerDocument from '../models/RojgarWorkerDocument.js';
import Expense from '../models/Expense.js';
import Settings from '../models/Settings.js';
import { parseDateOrNow } from './purchaseService.js';
import {
  MAX_ATTACHMENT_BYTES,
  validateAttachmentDataUrl,
  validateImageUrlOrDataUri
} from './security.js';
import {
  assertStoreKeyOwnership,
  createPresignedGetUrl,
  deleteS3Object,
  deleteS3Objects,
  extractS3KeyFromRef,
  isS3Configured,
  normalizeUploadMimeType,
  resolveMediaReadUrl
} from './s3Storage.js';
import {
  createExpenseForUser,
  ensureDefaultExpenseCategoriesForUser,
  updateExpenseForUser
} from './expenseService.js';
import {
  ROJGAR_ATTENDANCE_STATUSES,
  ROJGAR_PAYMENT_MODES,
  ROJGAR_WAGE_TYPES,
  computeAttendanceWage,
  computeShiftHours,
  computeWorkerBalanceFromEntries,
  formatRojgarIsoDate
} from '../../shared/rojgarAutomation.js';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeRojgarTime(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return '';
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return '';
  return `${String(hours).padStart(2, '0')}:${match[2]}`;
}

export async function getNextRojgarNumber(userId) {
  const updated = await Settings.findOneAndUpdate(
    { userId },
    { $inc: { rojgarCounter: 1 }, $setOnInsert: { rojgarPrefix: 'ROJ' } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const prefix = (updated?.rojgarPrefix || 'ROJ').trim() || 'ROJ';
  const counter = Number(updated?.rojgarCounter) || 1001;
  return `${prefix}-${counter}`;
}

export async function recalculateWorkerBalance(workerId, userId) {
  const wid = String(workerId || '');
  if (!wid || !userId) return 0;

  const entries = await RojgarEntry.find({ userId, workerId: wid }, 'amount type entryKind date').sort({
    date: 1,
    createdAt: 1
  });
  const stats = computeWorkerBalanceFromEntries(entries);
  const latestEntry = entries[entries.length - 1];
  const update = {
    balance: stats.balance,
    ...(latestEntry?.date ? { lastTransactionDate: latestEntry.date } : {})
  };
  await RojgarWorker.findOneAndUpdate({ _id: wid, userId }, { $set: update });
  return stats.balance;
}

function normalizePhoneField(rawPhone) {
  const val = String(rawPhone ?? '').trim();
  if (val && (val.length > 25 || !/^[\d+\s\-().]{6,25}$/.test(val))) {
    throw new Error('Please provide a valid worker phone number');
  }
  return val;
}

function normalizePaymentMode(rawMode) {
  const clean = String(rawMode || 'Cash').trim();
  return ROJGAR_PAYMENT_MODES.includes(clean) ? clean : 'Cash';
}

const ROJGAR_BANK_PAYMENT_MODES = new Set(['Bank Transfer', 'UPI', 'Card', 'Cheque']);

function buildPaymentAccountFields(data = {}, paymentMode = '') {
  if (!ROJGAR_BANK_PAYMENT_MODES.has(paymentMode)) {
    return { accountId: '', accountName: '' };
  }
  return {
    accountId: textField(data.accountId ?? data.paymentAccountId, 80),
    accountName: textField(data.accountName ?? data.paymentAccountName, 140)
  };
}

const WORKER_GENDERS = ['', 'MALE', 'FEMALE', 'OTHER'];
const WORKER_BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const WORKER_DOCUMENT_KINDS = ['AADHAAR', 'PAN', 'BANK', 'OTHER'];

function textField(raw, maxLength = 140) {
  return String(raw ?? '').trim().slice(0, maxLength);
}

function upperField(raw, maxLength = 40) {
  return textField(raw, maxLength).toUpperCase();
}

function normalizeOptionalDate(raw, label = 'date') {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const str = String(raw).trim();
  const parsed = new Date(str.includes('T') ? str : `${str}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Please provide a valid ${label}`);
  }
  return parsed;
}

function clampNumber(raw, min, max, fallback = 0, precision = 2) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const bounded = Math.max(min, Math.min(max, num));
  const factor = 10 ** precision;
  return Math.round(bounded * factor) / factor;
}

function normalizeWageType(raw, fallback = 'DAILY') {
  const val = String(raw || fallback).toUpperCase();
  return ROJGAR_WAGE_TYPES.includes(val) ? val : fallback;
}

function normalizeEmployeeCode(raw) {
  const val = upperField(raw, 30);
  if (!val) return '';
  if (!/^[A-Z0-9][A-Z0-9\-_/]{0,29}$/.test(val)) {
    throw new Error(
      'Employee code may contain letters, numbers, hyphen, underscore or slash (max 30 characters)'
    );
  }
  return val;
}

function normalizeGender(raw) {
  const val = String(raw ?? '').trim().toUpperCase();
  return WORKER_GENDERS.includes(val) ? val : '';
}

function normalizeBloodGroup(raw) {
  const val = String(raw ?? '').trim().toUpperCase();
  return WORKER_BLOOD_GROUPS.includes(val) ? val : '';
}

function normalizeTime(raw, fallback) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(raw ?? '').trim());
  if (!match) return fallback;
  return `${String(match[1]).padStart(2, '0')}:${match[2]}`;
}

function normalizePan(raw) {
  const val = upperField(raw, 10);
  if (!val) return '';
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(val)) {
    throw new Error('PAN number must be in the format ABCDE1234F');
  }
  return val;
}

function normalizeAadhaar(raw) {
  const val = String(raw ?? '').replace(/[\s-]/g, '');
  if (!val) return '';
  if (!/^\d{12}$/.test(val)) {
    throw new Error('Aadhaar number must contain exactly 12 digits');
  }
  return val;
}

function normalizeUan(raw) {
  const val = String(raw ?? '').replace(/[\s-]/g, '');
  if (!val) return '';
  if (!/^\d{12}$/.test(val)) {
    throw new Error('UAN number must contain exactly 12 digits');
  }
  return val;
}

function normalizeIfsc(raw) {
  // Strip spaces/hyphens first (users often paste "ICIC 0001874" or "ICIC-0001874"),
  // then validate so a valid code is never truncated into an invalid one.
  const val = String(raw ?? '').replace(/[\s-]+/g, '').toUpperCase();
  if (!val) return '';
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(val)) {
    throw new Error(
      `IFSC code "${val}" is not valid. It must be 11 characters like SBIN0001234`
    );
  }
  return val;
}

function normalizeBankAccount(raw) {
  const val = String(raw ?? '').replace(/\s/g, '');
  if (!val) return '';
  if (!/^\d{6,30}$/.test(val)) {
    throw new Error('Bank account number must contain 6 to 30 digits');
  }
  return val;
}

function normalizePhotoUrl(raw, storeUserId = '') {
  if (raw === undefined) return undefined;
  const val = String(raw ?? '').trim();
  if (!val) return '';
  if (val.startsWith('data:')) {
    const check = validateAttachmentDataUrl(val, {
      allowPdf: false,
      maxBytes: 512 * 1024,
      label: 'Worker photo'
    });
    if (!check.ok) throw new Error(check.message);
    return check.value;
  }
  const urlCheck = validateImageUrlOrDataUri(val, {
    maxLength: 512 * 1024,
    label: 'Worker photo',
    storeUserId,
    expectedFolder: 'worker-photos'
  });
  if (!urlCheck.ok) throw new Error(urlCheck.message);
  return urlCheck.value;
}

async function getNextEmployeeCode(userId) {
  const updated = await Settings.findOneAndUpdate(
    { userId },
    { $inc: { employeeCounter: 1 }, $setOnInsert: { employeePrefix: 'EMP' } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const prefix = String(updated?.employeePrefix || 'EMP').trim() || 'EMP';
  const rawCounter = Number(updated?.employeeCounter) || 0;
  const sequence = rawCounter > 1000 ? rawCounter : 1000 + Math.max(rawCounter, 1);
  return `${prefix}-${sequence}`;
}

async function assertEmployeeCodeAvailable({ userId, employeeCode, excludeWorkerId = '' }) {
  if (!employeeCode) return;
  const existing = await RojgarWorker.findOne({ userId, employeeCode });
  if (!existing) return;
  const existingId = String(existing._id || existing.id || '');
  if (excludeWorkerId && existingId === String(excludeWorkerId)) return;
  throw new Error(`Employee code "${employeeCode}" is already assigned to another worker.`);
}

function buildWorkerProfile(data = {}, storeUserId = '') {
  const salaryPaymentMode = normalizePaymentMode(data.salaryPaymentMode);
  const salaryAccount = ROJGAR_BANK_PAYMENT_MODES.has(salaryPaymentMode)
    ? {
        salaryAccountId: textField(data.salaryAccountId, 80),
        salaryAccountName: textField(data.salaryAccountName, 140)
      }
    : { salaryAccountId: '', salaryAccountName: '' };
  return {
    phone: normalizePhoneField(data.phone),
    roleTitle: textField(data.roleTitle || 'Helper', 80) || 'Helper',
    department: textField(data.department, 80),
    gender: normalizeGender(data.gender),
    bloodGroup: normalizeBloodGroup(data.bloodGroup),
    birthDate: normalizeOptionalDate(data.birthDate, 'birth date') ?? null,
    anniversaryDate: normalizeOptionalDate(data.anniversaryDate, 'anniversary date') ?? null,
    address: textField(data.address, 300),
    photoUrl: normalizePhotoUrl(data.photoUrl, storeUserId) ?? '',
    isConsultant: Boolean(data.isConsultant),
    wageType: normalizeWageType(data.wageType),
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

function isDisbursementKind(entryKind) {
  return entryKind === 'PAYOUT' || entryKind === 'ADVANCE';
}

async function syncLinkedExpenseForEntry({
  entry,
  worker,
  storeUserId,
  syncToBooks,
  createdByName = ''
}) {
  const canSync = Boolean(syncToBooks) && isDisbursementKind(entry.entryKind) && round2(entry.amount) > 0;

  if (!canSync) {
    if (entry.linkedExpenseId) {
      await Expense.findOneAndDelete({ _id: entry.linkedExpenseId, userId: storeUserId }).catch(() => null);
      entry.linkedExpenseId = '';
      entry.linkedExpenseNumber = '';
    }
    entry.syncToBooks = false;
    return entry;
  }

  await ensureDefaultExpenseCategoriesForUser(storeUserId);
  const titlePrefix = entry.entryKind === 'ADVANCE' ? 'Upad / Advance' : 'Rojgar Payout';
  const expensePayload = {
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

  let linkedExpense = null;
  if (entry.linkedExpenseId) {
    const existingExp = await Expense.findOne({ _id: entry.linkedExpenseId, userId: storeUserId }).catch(() => null);
    if (existingExp) {
      linkedExpense = await updateExpenseForUser({
        expense: existingExp,
        targetUserId: storeUserId,
        data: expensePayload
      });
    }
  }

  if (!linkedExpense) {
    linkedExpense = await createExpenseForUser({
      targetUserId: storeUserId,
      data: expensePayload,
      createdByName
    });
  }

  entry.syncToBooks = true;
  entry.linkedExpenseId = String(linkedExpense._id || linkedExpense.id || '');
  entry.linkedExpenseNumber = linkedExpense.expenseNumber || '';
  return entry;
}

export async function createRojgarWorkerForUser({ targetUserId, data = {} }) {
  const name = String(data.name || '').trim();
  if (!name || name.length > 140) {
    throw new Error('Worker name is required (max 140 characters)');
  }

  const requestedCode = normalizeEmployeeCode(data.employeeCode);
  await assertEmployeeCodeAvailable({ userId: targetUserId, employeeCode: requestedCode });
  const employeeCode = requestedCode || (await getNextEmployeeCode(targetUserId));

  const profile = buildWorkerProfile(data, targetUserId);
  const openingBalance = round2(data.openingBalance || 0);
  const joiningDate = parseDateOrNow(data.joiningDate);
  const status = data.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  const notes = String(data.notes || '').trim();

  let worker;
  try {
    worker = await RojgarWorker.create({
      userId: targetUserId,
      employeeCode,
      name,
      ...profile,
      joiningDate,
      openingBalance,
      balance: openingBalance,
      status,
      notes,
      lastTransactionDate: joiningDate
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw new Error(`Employee code "${employeeCode}" is already assigned to another worker.`);
    }
    throw err;
  }

  if (Math.abs(openingBalance) > 0.001) {
    const openingDateKey = formatRojgarIsoDate(joiningDate);
    await RojgarEntry.create({
      userId: targetUserId,
      workerId: String(worker._id),
      workerName: worker.name,
      entryNumber: 'OPENING',
      date: joiningDate,
      dateKey: openingDateKey,
      entryKind: 'OPENING',
      type: openingBalance > 0 ? 'CREDIT' : 'DEBIT',
      amount: Math.abs(openingBalance),
      note: openingBalance > 0 ? 'Opening payable balance' : 'Opening advance (Upad) balance'
    });
    await recalculateWorkerBalance(worker._id, targetUserId);
  }

  const fresh = await RojgarWorker.findById(worker._id);
  return fresh || worker;
}

export async function updateRojgarWorkerForUser({ worker, targetUserId, data = {} }) {
  const wid = String(worker._id || worker.id);

  if (data.name !== undefined) {
    const clean = String(data.name || '').trim();
    if (!clean || clean.length > 140) {
      throw new Error('Worker name is required (max 140 characters)');
    }
    worker.name = clean;
  }

  if (data.employeeCode !== undefined) {
    const code = normalizeEmployeeCode(data.employeeCode);
    if (code && code !== String(worker.employeeCode || '')) {
      await assertEmployeeCodeAvailable({
        userId: targetUserId,
        employeeCode: code,
        excludeWorkerId: wid
      });
    }
    worker.employeeCode = code || worker.employeeCode || (await getNextEmployeeCode(targetUserId));
  }

  const directFields = [
    'department',
    'gender',
    'bloodGroup',
    'address',
    'isConsultant',
    'salaryPaymentMode',
    'salaryAccountId',
    'salaryAccountName',
    'shiftName',
    'shiftInTime',
    'shiftOutTime',
    'noAttendanceCheck',
    'allowedLateMinutes',
    'allowedEarlyMinutes',
    'panNo',
    'aadhaarNo',
    'uanNo',
    'pfNo',
    'esicNo',
    'bankName',
    'bankAccountHolder',
    'bankAccountNumber',
    'bankIfsc',
    'bankBranch',
    'ptEnabled',
    'ptAmount',
    'pfEnabled',
    'pfPercent',
    'pfWageCeiling',
    'tdsEnabled',
    'tdsPercent',
    'esicEnabled',
    'esicPercent',
    'esicWageCeiling',
    'loanEnabled',
    'loanInstallment'
  ];

  if (directFields.some((key) => data[key] !== undefined)) {
    const merged = buildWorkerProfile({
      ...(worker.toObject?.() ?? worker),
      ...data
    }, targetUserId);
    for (const key of directFields) {
      if (data[key] !== undefined) worker[key] = merged[key];
    }
  }

  if (
    data.salaryPaymentMode !== undefined &&
    !ROJGAR_BANK_PAYMENT_MODES.has(worker.salaryPaymentMode)
  ) {
    worker.salaryAccountId = '';
    worker.salaryAccountName = '';
  }

  if (data.phone !== undefined) worker.phone = normalizePhoneField(data.phone);
  if (data.roleTitle !== undefined) {
    worker.roleTitle = String(data.roleTitle || 'Helper').trim().slice(0, 80) || 'Helper';
  }
  if (data.wageType !== undefined) worker.wageType = normalizeWageType(data.wageType, worker.wageType);
  if (data.wageRate !== undefined) worker.wageRate = Math.max(0, round2(data.wageRate));
  if (data.monthlyWorkingDays !== undefined) {
    worker.monthlyWorkingDays = Math.max(1, Math.min(31, Number(data.monthlyWorkingDays) || 30));
  }
  if (data.birthDate !== undefined) worker.birthDate = normalizeOptionalDate(data.birthDate, 'birth date');
  if (data.anniversaryDate !== undefined) {
    worker.anniversaryDate = normalizeOptionalDate(data.anniversaryDate, 'anniversary date');
  }
  if (data.pfJoiningDate !== undefined) {
    worker.pfJoiningDate = normalizeOptionalDate(data.pfJoiningDate, 'PF joining date');
  }
  let prevPhotoS3Key = '';
  if (data.photoUrl !== undefined) {
    const nextPhoto = normalizePhotoUrl(data.photoUrl, targetUserId);
    if (nextPhoto !== undefined) {
      if (isS3Configured() && worker.photoUrl && nextPhoto !== worker.photoUrl) {
        prevPhotoS3Key = extractS3KeyFromRef(worker.photoUrl);
      }
      worker.photoUrl = nextPhoto;
    }
  }
  if (data.joiningDate !== undefined) worker.joiningDate = parseDateOrNow(data.joiningDate);
  if (data.status !== undefined) worker.status = data.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  if (data.notes !== undefined) worker.notes = String(data.notes || '').trim();

  const openingChanged = data.openingBalance !== undefined;
  if (openingChanged) {
    worker.openingBalance = round2(data.openingBalance || 0);
  }

  try {
    await worker.save();
  } catch (err) {
    if (err?.code === 11000) {
      throw new Error(`Employee code "${worker.employeeCode}" is already assigned to another worker.`);
    }
    throw err;
  }

  if (prevPhotoS3Key) {
    await deleteS3Object(prevPhotoS3Key);
  }

  if (data.name !== undefined) {
    await RojgarEntry.updateMany({ userId: targetUserId, workerId: wid }, { $set: { workerName: worker.name } });
  }
  if (openingChanged) {
    const existingOpening = await RojgarEntry.findOne({
      userId: targetUserId,
      workerId: wid,
      entryKind: 'OPENING'
    });
    if (Math.abs(worker.openingBalance) <= 0.001) {
      if (existingOpening) {
        await RojgarEntry.deleteOne({ _id: existingOpening._id, userId: targetUserId });
      }
    } else if (existingOpening) {
      existingOpening.type = worker.openingBalance > 0 ? 'CREDIT' : 'DEBIT';
      existingOpening.amount = Math.abs(worker.openingBalance);
      existingOpening.workerName = worker.name;
      existingOpening.note =
        worker.openingBalance > 0 ? 'Opening payable balance' : 'Opening advance (Upad) balance';
      await existingOpening.save();
    } else {
      const openingDate = worker.joiningDate || new Date();
      await RojgarEntry.create({
        userId: targetUserId,
        workerId: wid,
        workerName: worker.name,
        entryNumber: 'OPENING',
        date: openingDate,
        dateKey: formatRojgarIsoDate(openingDate),
        entryKind: 'OPENING',
        type: worker.openingBalance > 0 ? 'CREDIT' : 'DEBIT',
        amount: Math.abs(worker.openingBalance),
        note:
          worker.openingBalance > 0 ? 'Opening payable balance' : 'Opening advance (Upad) balance'
      });
    }
  }

  await recalculateWorkerBalance(wid, targetUserId);
  return (await RojgarWorker.findById(wid)) || worker;
}

export async function deleteRojgarWorkerForUser({ worker, targetUserId }) {
  const wid = String(worker._id || worker.id);
  const entries = await RojgarEntry.find({ userId: targetUserId, workerId: wid }, 'entryKind');

  if (entries.length > 0) {
    const attendanceCount = entries.filter((e) => e.entryKind === 'ATTENDANCE').length;
    const salaryCount = entries.filter((e) =>
      ['PAYOUT', 'ADVANCE', 'BONUS', 'DEDUCTION'].includes(e.entryKind)
    ).length;
    const openingCount = entries.filter((e) => e.entryKind === 'OPENING').length;
    const details = [];
    if (attendanceCount > 0) details.push(`${attendanceCount} attendance record(s)`);
    if (salaryCount > 0) details.push(`${salaryCount} salary/transaction record(s)`);
    if (openingCount > 0) details.push(`${openingCount} opening balance record(s)`);
    throw new Error(
      `Cannot delete ${worker.name}. ${details.join(
        ', '
      )} exist. Delete those ledger records first, or mark the worker inactive instead.`
    );
  }

  let s3KeysToDelete = [];
  if (isS3Configured()) {
    const workerPhotoKey = extractS3KeyFromRef(worker?.photoUrl);
    if (workerPhotoKey) s3KeysToDelete.push(workerPhotoKey);
    try {
      const docs = await RojgarWorkerDocument.find({ userId: targetUserId, workerId: wid }, 's3Key');
      if (Array.isArray(docs)) {
        s3KeysToDelete.push(...docs.map((d) => d?.s3Key).filter(Boolean));
      }
    } catch {
      // Continue deleting worker even if S3 key lookup fails
    }
  }

  await RojgarWorkerDocument.deleteMany({ userId: targetUserId, workerId: wid }).catch(() => null);
  await RojgarWorker.deleteOne({ _id: wid, userId: targetUserId });
  if (s3KeysToDelete.length > 0) {
    await deleteS3Objects(s3KeysToDelete);
  }
  return { deletedWorkerId: wid, deletedEntries: 0 };
}

export async function listRojgarWorkerDocuments({ userId, workerId }) {
  return RojgarWorkerDocument.find({ userId, workerId: String(workerId) }, '-dataUrl -s3Key').sort({ createdAt: -1 });
}

export async function addRojgarWorkerDocument({ userId, workerId, data = {} }) {
  const kind = WORKER_DOCUMENT_KINDS.includes(String(data.kind || '').toUpperCase())
    ? String(data.kind).toUpperCase()
    : 'OTHER';
  const label = kind === 'OTHER' ? 'Document' : `${kind} document`;

  const s3KeyRaw = String(data.s3Key || '').trim();
  if (s3KeyRaw) {
    const verifiedKey = assertStoreKeyOwnership(s3KeyRaw, userId, { expectedFolder: 'worker-docs' });
    const mimeType = normalizeUploadMimeType(data.mimeType, { allowPdf: true });
    if (!mimeType) {
      throw new Error(`${label} must be a PNG, JPG, WebP, GIF image or PDF file.`);
    }
    const size = Number(data.size);
    if (!Number.isFinite(size) || size <= 0) {
      throw new Error(`${label} size must be a positive number.`);
    }
    if (size > MAX_ATTACHMENT_BYTES) {
      const limitMb = Math.round((MAX_ATTACHMENT_BYTES / (1024 * 1024)) * 10) / 10;
      throw new Error(`${label} exceeds the maximum allowed size of ${limitMb} MB.`);
    }

    return RojgarWorkerDocument.create({
      userId,
      workerId: String(workerId),
      kind,
      name: textField(data.name, 100) || kind,
      fileName: textField(data.fileName, 160),
      mimeType,
      dataUrl: '',
      s3Key: verifiedKey,
      storageProvider: 's3',
      size
    });
  }

  const check = validateAttachmentDataUrl(data.dataUrl, { label });
  if (!check.ok) throw new Error(check.message);

  return RojgarWorkerDocument.create({
    userId,
    workerId: String(workerId),
    kind,
    name: textField(data.name, 100) || kind,
    fileName: textField(data.fileName, 160),
    mimeType: check.mimeType,
    dataUrl: check.value,
    s3Key: '',
    storageProvider: 'inline',
    size: check.size
  });
}

export async function resolveWorkerMediaUrls(worker) {
  const obj = worker?.toJSON ? worker.toJSON() : { ...worker };
  if (obj.photoUrl && String(obj.photoUrl).startsWith('s3://')) {
    obj.photoUrl = await resolveMediaReadUrl(obj.photoUrl, { allowPublicCdn: false });
  }
  return obj;
}

export async function resolveWorkerDocumentAccessPayload(document) {
  const obj = document?.toJSON ? document.toJSON() : { ...document };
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
  await RojgarWorkerDocument.deleteOne({ _id: document._id, userId });
  if (document?.s3Key) {
    await deleteS3Object(document.s3Key);
  }
  return { deletedId: String(document._id) };
}

export async function markAttendanceForUser({
  targetUserId,
  dateInput,
  records = [],
  createdByName = ''
}) {
  const dateObj = parseDateOrNow(dateInput);
  const dateKey = formatRojgarIsoDate(dateInput || dateObj);
  if (!dateKey) {
    throw new Error('Valid attendance date is required');
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('At least one attendance record is required');
  }

  const savedEntries = [];
  const touchedWorkerIds = new Set();
  const skippedWorkerIds = [];

  for (const rec of records) {
    const wid = String(rec.workerId || '').trim();
    if (!wid) continue;
    const worker = await RojgarWorker.findOne({ _id: wid, userId: targetUserId });
    if (!worker) {
      throw new Error('Worker not found in your store');
    }
    if (worker.noAttendanceCheck) {
      throw new Error(`Attendance check is disabled for ${worker.name}`);
    }
    const joiningDateKey = worker.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : '';
    if (joiningDateKey && dateKey < joiningDateKey) {
      skippedWorkerIds.push(wid);
      continue;
    }

    const status = ROJGAR_ATTENDANCE_STATUSES.includes(String(rec.attendanceStatus || '').toUpperCase())
      ? String(rec.attendanceStatus).toUpperCase()
      : 'PRESENT';

    const inTime = normalizeRojgarTime(rec.inTime);
    const outTime = normalizeRojgarTime(rec.outTime);
    const hoursFromTimes = inTime && outTime ? computeShiftHours(inTime, outTime) : 0;
    const requestedWorkedHours =
      Number(rec.workedHours) > 0 ? Number(rec.workedHours) : hoursFromTimes;

    const wage = computeAttendanceWage({
      wageType: worker.wageType,
      wageRate: worker.wageRate,
      monthlyWorkingDays: worker.monthlyWorkingDays,
      attendanceStatus: status,
      overtimeHours: rec.overtimeHours,
      overtimeAmount: rec.overtimeAmount,
      workedHours: requestedWorkedHours,
      shiftHours: computeShiftHours(worker.shiftInTime, worker.shiftOutTime)
    });
    const workedHoursOnEntry =
      wage.attendanceStatus === 'ABSENT' || wage.attendanceStatus === 'LEAVE'
        ? 0
        : round2(wage.workedHours || requestedWorkedHours || 0);

    const existing = await RojgarEntry.findOne({
      userId: targetUserId,
      workerId: wid,
      dateKey,
      entryKind: 'ATTENDANCE'
    });

    if (existing) {
      existing.workerName = worker.name;
      existing.date = dateObj;
      existing.attendanceStatus = wage.attendanceStatus;
      existing.baseWage = wage.baseWage;
      if (rec.inTime !== undefined) existing.inTime = inTime;
      if (rec.outTime !== undefined) existing.outTime = outTime;
      existing.workedHours = workedHoursOnEntry;
      existing.overtimeHours = wage.overtimeHours;
      existing.overtimeAmount = wage.overtimeAmount;
      existing.amount = wage.totalEarned;
      existing.note = String(rec.note ?? existing.note ?? '').trim();
      if (createdByName) existing.createdByName = createdByName;
      await existing.save();
      savedEntries.push(existing);
    } else {
      const entryNumber = await getNextRojgarNumber(targetUserId);
      const created = await RojgarEntry.create({
        userId: targetUserId,
        workerId: wid,
        workerName: worker.name,
        entryNumber,
        date: dateObj,
        dateKey,
        entryKind: 'ATTENDANCE',
        type: 'CREDIT',
        attendanceStatus: wage.attendanceStatus,
        baseWage: wage.baseWage,
        inTime,
        outTime,
        workedHours: workedHoursOnEntry,
        overtimeHours: wage.overtimeHours,
        overtimeAmount: wage.overtimeAmount,
        amount: wage.totalEarned,
        note: String(rec.note || '').trim(),
        createdByName
      });
      savedEntries.push(created);
    }
    touchedWorkerIds.add(wid);
  }

  for (const wid of touchedWorkerIds) {
    await recalculateWorkerBalance(wid, targetUserId);
  }

  if (savedEntries.length === 0 && skippedWorkerIds.length > 0) {
    throw new Error('Attendance cannot be marked before the joining date');
  }

  return { dateKey, count: savedEntries.length, entries: savedEntries, skippedWorkerIds };
}

export async function createRojgarTransactionForUser({
  targetUserId,
  data = {},
  createdByName = ''
}) {
  const wid = String(data.workerId || '').trim();
  if (!wid) {
    throw new Error('Worker selection is required');
  }
  const worker = await RojgarWorker.findOne({ _id: wid, userId: targetUserId });
  if (!worker) {
    throw new Error('Worker not found in your store');
  }

  const entryKind = String(data.entryKind || 'PAYOUT').toUpperCase();
  if (!['PAYOUT', 'ADVANCE', 'BONUS', 'DEDUCTION'].includes(entryKind)) {
    throw new Error('Entry kind must be PAYOUT, ADVANCE, BONUS, or DEDUCTION');
  }

  const amount = round2(data.amount);
  if (amount <= 0) {
    throw new Error('Amount must be greater than 0');
  }

  const entryDate = parseDateOrNow(data.date);
  const dateKey = formatRojgarIsoDate(data.date || entryDate);
  const entryNumber = String(data.entryNumber || '').trim() || (await getNextRojgarNumber(targetUserId));
  const type = entryKind === 'BONUS' ? 'CREDIT' : 'DEBIT';
  const paymentMode = isDisbursementKind(entryKind)
    ? normalizePaymentMode(data.paymentMode)
    : '';
  const paymentAccount = buildPaymentAccountFields(data, paymentMode);

  const entry = new RojgarEntry({
    userId: targetUserId,
    workerId: String(worker._id),
    workerName: worker.name,
    entryNumber,
    date: entryDate,
    dateKey,
    entryKind,
    type,
    amount,
    paymentMode,
    ...paymentAccount,
    referenceNumber: String(data.referenceNumber || '').trim(),
    syncToBooks: false,
    note: String(data.note || '').trim(),
    createdByName: String(createdByName || '').trim()
  });

  const shouldSync = data.syncToBooks !== undefined ? Boolean(data.syncToBooks) : isDisbursementKind(entryKind);
  await syncLinkedExpenseForEntry({
    entry,
    worker,
    storeUserId: targetUserId,
    syncToBooks: shouldSync,
    createdByName
  });

  await entry.save();
  const newBalance = await recalculateWorkerBalance(worker._id, targetUserId);
  return { entry, balance: newBalance };
}

export async function updateRojgarEntryForUser({
  entry,
  targetUserId,
  data = {},
  createdByName = ''
}) {
  const worker = await RojgarWorker.findOne({ _id: entry.workerId, userId: targetUserId });
  if (!worker) {
    throw new Error('Worker not found for this entry');
  }

  if (entry.entryKind === 'OPENING') {
    throw new Error('Edit opening balance from the worker profile');
  }

  if (entry.entryKind === 'ATTENDANCE') {
    const nextDate = data.date !== undefined ? parseDateOrNow(data.date) : entry.date;
    const nextDateKey = data.date !== undefined ? formatRojgarIsoDate(data.date || nextDate) : entry.dateKey;
    const joiningDateKey = worker.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : '';
    if (joiningDateKey && nextDateKey < joiningDateKey) {
      throw new Error('Attendance cannot be marked before the joining date');
    }
    const nextStatus =
      data.attendanceStatus !== undefined &&
      ROJGAR_ATTENDANCE_STATUSES.includes(String(data.attendanceStatus).toUpperCase())
        ? String(data.attendanceStatus).toUpperCase()
        : entry.attendanceStatus || 'PRESENT';
    const nextOtHours = data.overtimeHours !== undefined ? data.overtimeHours : entry.overtimeHours;
    const nextOtAmt = data.overtimeAmount !== undefined ? data.overtimeAmount : entry.overtimeAmount;
    const nextInTime = data.inTime !== undefined ? normalizeRojgarTime(data.inTime) : entry.inTime || '';
    const nextOutTime =
      data.outTime !== undefined ? normalizeRojgarTime(data.outTime) : entry.outTime || '';
    const hoursFromTimes =
      nextInTime && nextOutTime ? computeShiftHours(nextInTime, nextOutTime) : 0;
    const nextWorkedHours =
      data.workedHours !== undefined && Number(data.workedHours) > 0
        ? Number(data.workedHours)
        : hoursFromTimes || (data.workedHours !== undefined ? 0 : entry.workedHours);

    const wage = computeAttendanceWage({
      wageType: worker.wageType,
      wageRate: worker.wageRate,
      monthlyWorkingDays: worker.monthlyWorkingDays,
      attendanceStatus: nextStatus,
      overtimeHours: nextOtHours,
      overtimeAmount: nextOtAmt,
      workedHours: nextWorkedHours,
      shiftHours: computeShiftHours(worker.shiftInTime, worker.shiftOutTime)
    });

    entry.date = nextDate;
    entry.dateKey = nextDateKey;
    entry.attendanceStatus = wage.attendanceStatus;
    entry.baseWage = wage.baseWage;
    entry.inTime = nextInTime;
    entry.outTime = nextOutTime;
    entry.workedHours =
      wage.attendanceStatus === 'ABSENT' || wage.attendanceStatus === 'LEAVE'
        ? 0
        : round2(wage.workedHours || nextWorkedHours || 0);
    entry.overtimeHours = wage.overtimeHours;
    entry.overtimeAmount = wage.overtimeAmount;
    entry.amount = wage.totalEarned;
    if (data.note !== undefined) entry.note = String(data.note || '').trim();
    await entry.save();
    const newBalance = await recalculateWorkerBalance(worker._id, targetUserId);
    return { entry, balance: newBalance };
  }

  if (data.entryKind !== undefined) {
    const nextKind = String(data.entryKind).toUpperCase();
    if (['PAYOUT', 'ADVANCE', 'BONUS', 'DEDUCTION'].includes(nextKind)) {
      entry.entryKind = nextKind;
      entry.type = nextKind === 'BONUS' ? 'CREDIT' : 'DEBIT';
    }
  }
  if (data.amount !== undefined) {
    const amt = round2(data.amount);
    if (amt <= 0) throw new Error('Amount must be greater than 0');
    entry.amount = amt;
  }
  if (data.date !== undefined) {
    const dt = parseDateOrNow(data.date);
    entry.date = dt;
    entry.dateKey = formatRojgarIsoDate(data.date || dt);
  }
  if (data.paymentMode !== undefined) {
    entry.paymentMode = isDisbursementKind(entry.entryKind)
      ? normalizePaymentMode(data.paymentMode)
      : '';
  }
  const accountFieldsProvided = [
    'accountId',
    'accountName',
    'paymentAccountId',
    'paymentAccountName'
  ].some((key) => data[key] !== undefined);
  if (data.paymentMode !== undefined || accountFieldsProvided) {
    const nextAccount = buildPaymentAccountFields(data, entry.paymentMode);
    entry.accountId = nextAccount.accountId;
    entry.accountName = nextAccount.accountName;
  }
  if (!isDisbursementKind(entry.entryKind)) {
    entry.accountId = '';
    entry.accountName = '';
  }
  if (data.referenceNumber !== undefined) entry.referenceNumber = String(data.referenceNumber || '').trim();
  if (data.note !== undefined) entry.note = String(data.note || '').trim();

  const nextSync = data.syncToBooks !== undefined ? Boolean(data.syncToBooks) : Boolean(entry.syncToBooks);
  await syncLinkedExpenseForEntry({
    entry,
    worker,
    storeUserId: targetUserId,
    syncToBooks: nextSync,
    createdByName
  });

  await entry.save();
  const newBalance = await recalculateWorkerBalance(worker._id, targetUserId);
  return { entry, balance: newBalance };
}

export async function deleteRojgarEntryForUser({ entry, targetUserId }) {
  if (entry.entryKind === 'OPENING') {
    throw new Error('Opening balance cannot be deleted directly; update it on the worker profile');
  }
  if (entry.linkedExpenseId) {
    await Expense.findOneAndDelete({ _id: entry.linkedExpenseId, userId: targetUserId }).catch(() => null);
  }
  const wid = String(entry.workerId || '');
  await RojgarEntry.deleteOne({ _id: entry._id, userId: targetUserId });
  const newBalance = await recalculateWorkerBalance(wid, targetUserId);
  return { deletedId: String(entry._id), workerId: wid, balance: newBalance };
}

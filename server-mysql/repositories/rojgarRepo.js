import { exec, query, queryOne } from '../config/db.js';
import { ensureId, isValidId } from '../lib/ids.js';
import {
  addTimestamps,
  fromMysqlDate,
  nullableStr,
  str,
  toBool,
  toInt,
  toMysqlDate,
  toNum,
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

// --- Rojgar Workers ---

export function mapRojgarWorker(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    employeeCode: str(row.employee_code),
    name: str(row.name),
    phone: str(row.phone),
    roleTitle: str(row.role_title, 'Helper'),
    department: str(row.department),
    gender: str(row.gender),
    bloodGroup: str(row.blood_group),
    birthDate: fromMysqlDate(row.birth_date),
    anniversaryDate: fromMysqlDate(row.anniversary_date),
    address: str(row.address),
    photoUrl: str(row.photo_url),
    isConsultant: toBool(row.is_consultant, false),
    wageType: str(row.wage_type, 'DAILY'),
    wageRate: toNum(row.wage_rate, 0),
    monthlyWorkingDays: toInt(row.monthly_working_days, 30),
    salaryPaymentMode: str(row.salary_payment_mode, 'Cash'),
    salaryAccountId: str(row.salary_account_id),
    salaryAccountName: str(row.salary_account_name),
    shiftName: str(row.shift_name, 'General'),
    shiftInTime: str(row.shift_in_time, '09:00'),
    shiftOutTime: str(row.shift_out_time, '18:00'),
    noAttendanceCheck: toBool(row.no_attendance_check, false),
    allowedLateMinutes: toInt(row.allowed_late_minutes, 0),
    allowedEarlyMinutes: toInt(row.allowed_early_minutes, 0),
    panNo: str(row.pan_no),
    aadhaarNo: str(row.aadhaar_no),
    uanNo: str(row.uan_no),
    pfNo: str(row.pf_no),
    esicNo: str(row.esic_no),
    pfJoiningDate: fromMysqlDate(row.pf_joining_date),
    bankName: str(row.bank_name),
    bankAccountHolder: str(row.bank_account_holder),
    bankAccountNumber: str(row.bank_account_number),
    bankIfsc: str(row.bank_ifsc),
    bankBranch: str(row.bank_branch),
    ptEnabled: toBool(row.pt_enabled, false),
    ptAmount: toNum(row.pt_amount, 200),
    pfEnabled: toBool(row.pf_enabled, false),
    pfPercent: toNum(row.pf_percent, 12),
    pfWageCeiling: toNum(row.pf_wage_ceiling, 15000),
    tdsEnabled: toBool(row.tds_enabled, false),
    tdsPercent: toNum(row.tds_percent, 0),
    esicEnabled: toBool(row.esic_enabled, false),
    esicPercent: toNum(row.esic_percent, 0.75),
    esicWageCeiling: toNum(row.esic_wage_ceiling, 21000),
    loanEnabled: toBool(row.loan_enabled, false),
    loanInstallment: toNum(row.loan_installment, 0),
    joiningDate: fromMysqlDate(row.joining_date),
    openingBalance: toNum(row.opening_balance, 0),
    balance: toNum(row.balance, 0),
    status: str(row.status, 'ACTIVE'),
    notes: str(row.notes),
    lastTransactionDate: fromMysqlDate(row.last_transaction_date),
    ...addTimestamps(row)
  };
}

export async function listRojgarWorkersByUser(userId, conn = null) {
  const rows = await query(
    'SELECT * FROM rojgar_workers WHERE user_id = ? ORDER BY name ASC',
    [String(userId)],
    conn
  );
  return rows.map(mapRojgarWorker);
}

export async function findRojgarWorkerById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM rojgar_workers WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM rojgar_workers WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapRojgarWorker(await queryOne(sql, params, conn));
}

export async function findRojgarWorkerByCode(userId, employeeCode, { excludeId = null } = {}, conn = null) {
  const clean = trimmedStr(employeeCode).toUpperCase();
  if (!clean) return null;
  const params = [String(userId), clean];
  let exSql = '';
  if (excludeId && isValidId(excludeId)) { exSql = ' AND id <> ?'; params.push(String(excludeId)); }
  return mapRojgarWorker(
    await queryOne(
      `SELECT * FROM rojgar_workers WHERE user_id = ? AND employee_code = ?${exSql} LIMIT 1`,
      params,
      conn
    )
  );
}

export async function createRojgarWorker(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO rojgar_workers
      (id, user_id, employee_code, name, phone, role_title, department, gender, blood_group, birth_date, anniversary_date,
       address, photo_url, is_consultant, wage_type, wage_rate, monthly_working_days, salary_payment_mode,
       salary_account_id, salary_account_name, shift_name, shift_in_time, shift_out_time, no_attendance_check,
       allowed_late_minutes, allowed_early_minutes, pan_no, aadhaar_no, uan_no, pf_no, esic_no, pf_joining_date,
       bank_name, bank_account_holder, bank_account_number, bank_ifsc, bank_branch,
       pt_enabled, pt_amount, pf_enabled, pf_percent, pf_wage_ceiling, tds_enabled, tds_percent,
       esic_enabled, esic_percent, esic_wage_ceiling, loan_enabled, loan_installment,
       joining_date, opening_balance, balance, status, notes, last_transaction_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), nullableStr(trimmedStr(data.employeeCode).toUpperCase()),
      trimmedStr(data.name), trimmedStr(data.phone), trimmedStr(data.roleTitle, 'Helper'),
      trimmedStr(data.department), str(data.gender), trimmedStr(data.bloodGroup),
      toMysqlDate(data.birthDate), toMysqlDate(data.anniversaryDate),
      trimmedStr(data.address), str(data.photoUrl), toTinyInt(data.isConsultant, 0),
      str(data.wageType, 'DAILY'), toNum(data.wageRate, 0), toInt(data.monthlyWorkingDays, 30),
      str(data.salaryPaymentMode, 'Cash'), str(data.salaryAccountId), trimmedStr(data.salaryAccountName),
      trimmedStr(data.shiftName, 'General'), str(data.shiftInTime, '09:00'), str(data.shiftOutTime, '18:00'),
      toTinyInt(data.noAttendanceCheck, 0), toInt(data.allowedLateMinutes, 0), toInt(data.allowedEarlyMinutes, 0),
      trimmedStr(data.panNo).toUpperCase(), trimmedStr(data.aadhaarNo), trimmedStr(data.uanNo),
      trimmedStr(data.pfNo), trimmedStr(data.esicNo), toMysqlDate(data.pfJoiningDate),
      trimmedStr(data.bankName), trimmedStr(data.bankAccountHolder), trimmedStr(data.bankAccountNumber),
      trimmedStr(data.bankIfsc).toUpperCase(), trimmedStr(data.bankBranch),
      toTinyInt(data.ptEnabled, 0), toNum(data.ptAmount, 200), toTinyInt(data.pfEnabled, 0),
      toNum(data.pfPercent, 12), toNum(data.pfWageCeiling, 15000), toTinyInt(data.tdsEnabled, 0),
      toNum(data.tdsPercent, 0), toTinyInt(data.esicEnabled, 0), toNum(data.esicPercent, 0.75),
      toNum(data.esicWageCeiling, 21000), toTinyInt(data.loanEnabled, 0), toNum(data.loanInstallment, 0),
      toMysqlDate(data.joiningDate || now), toNum(data.openingBalance, 0), toNum(data.balance, 0),
      str(data.status, 'ACTIVE'), trimmedStr(data.notes), toMysqlDate(data.lastTransactionDate || now),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findRojgarWorkerById(id, data.userId, conn);
}

export async function updateRojgarWorker(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const map = {
    employeeCode: ['employee_code', (v) => nullableStr(trimmedStr(v).toUpperCase())],
    name: ['name', trimmedStr], phone: ['phone', trimmedStr], roleTitle: ['role_title', trimmedStr],
    department: ['department', trimmedStr], gender: ['gender', str], bloodGroup: ['blood_group', trimmedStr],
    birthDate: ['birth_date', toMysqlDate], anniversaryDate: ['anniversary_date', toMysqlDate],
    address: ['address', trimmedStr], photoUrl: ['photo_url', str], isConsultant: ['is_consultant', (v) => toTinyInt(v, 0)],
    wageType: ['wage_type', str], wageRate: ['wage_rate', (v) => toNum(v, 0)],
    monthlyWorkingDays: ['monthly_working_days', (v) => toInt(v, 30)],
    salaryPaymentMode: ['salary_payment_mode', str], salaryAccountId: ['salary_account_id', str],
    salaryAccountName: ['salary_account_name', trimmedStr], shiftName: ['shift_name', trimmedStr],
    shiftInTime: ['shift_in_time', str], shiftOutTime: ['shift_out_time', str],
    noAttendanceCheck: ['no_attendance_check', (v) => toTinyInt(v, 0)],
    allowedLateMinutes: ['allowed_late_minutes', (v) => toInt(v, 0)],
    allowedEarlyMinutes: ['allowed_early_minutes', (v) => toInt(v, 0)],
    panNo: ['pan_no', (v) => trimmedStr(v).toUpperCase()], aadhaarNo: ['aadhaar_no', trimmedStr],
    uanNo: ['uan_no', trimmedStr], pfNo: ['pf_no', trimmedStr], esicNo: ['esic_no', trimmedStr],
    pfJoiningDate: ['pf_joining_date', toMysqlDate], bankName: ['bank_name', trimmedStr],
    bankAccountHolder: ['bank_account_holder', trimmedStr], bankAccountNumber: ['bank_account_number', trimmedStr],
    bankIfsc: ['bank_ifsc', (v) => trimmedStr(v).toUpperCase()], bankBranch: ['bank_branch', trimmedStr],
    ptEnabled: ['pt_enabled', (v) => toTinyInt(v, 0)], ptAmount: ['pt_amount', (v) => toNum(v, 200)],
    pfEnabled: ['pf_enabled', (v) => toTinyInt(v, 0)], pfPercent: ['pf_percent', (v) => toNum(v, 12)],
    pfWageCeiling: ['pf_wage_ceiling', (v) => toNum(v, 15000)], tdsEnabled: ['tds_enabled', (v) => toTinyInt(v, 0)],
    tdsPercent: ['tds_percent', (v) => toNum(v, 0)], esicEnabled: ['esic_enabled', (v) => toTinyInt(v, 0)],
    esicPercent: ['esic_percent', (v) => toNum(v, 0.75)], esicWageCeiling: ['esic_wage_ceiling', (v) => toNum(v, 21000)],
    loanEnabled: ['loan_enabled', (v) => toTinyInt(v, 0)], loanInstallment: ['loan_installment', (v) => toNum(v, 0)],
    joiningDate: ['joining_date', toMysqlDate], openingBalance: ['opening_balance', (v) => toNum(v, 0)],
    balance: ['balance', (v) => toNum(v, 0)], status: ['status', str], notes: ['notes', trimmedStr],
    lastTransactionDate: ['last_transaction_date', toMysqlDate]
  };
  const sets = [];
  const params = [];
  for (const [k, [col, fn]] of Object.entries(map)) {
    if (patch[k] !== undefined) { sets.push(`${col} = ?`); params.push(fn(patch[k])); }
  }
  if (sets.length > 0) {
    sets.push('updated_at = ?');
    params.push(toMysqlDate(new Date()));
    params.push(String(id), String(userId));
    await exec(`UPDATE rojgar_workers SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, conn);
  }
  return findRojgarWorkerById(id, userId, conn);
}

export async function deleteRojgarWorkerById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM rojgar_workers WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Rojgar Entries ---

export function mapRojgarEntry(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    workerId: str(row.worker_id),
    workerName: str(row.worker_name),
    entryNumber: str(row.entry_number),
    date: fromMysqlDate(row.entry_date),
    dateKey: str(row.date_key),
    entryKind: str(row.entry_kind),
    type: str(row.type),
    attendanceStatus: str(row.attendance_status),
    baseWage: toNum(row.base_wage, 0),
    inTime: str(row.in_time),
    outTime: str(row.out_time),
    workedHours: toNum(row.worked_hours, 0),
    overtimeHours: toNum(row.overtime_hours, 0),
    overtimeAmount: toNum(row.overtime_amount, 0),
    amount: toNum(row.amount, 0),
    paymentMode: str(row.payment_mode),
    accountId: str(row.account_id),
    accountName: str(row.account_name),
    referenceNumber: str(row.reference_number),
    syncToBooks: toBool(row.sync_to_books, false),
    linkedExpenseId: str(row.linked_expense_id),
    linkedExpenseNumber: str(row.linked_expense_number),
    note: str(row.note),
    createdByName: str(row.created_by_name),
    ...addTimestamps(row)
  };
}

export async function listRojgarEntriesByUser(userId, { workerId = '', dateKey = '', entryKind = '' } = {}, conn = null) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (workerId) { conds.push('worker_id = ?'); params.push(String(workerId)); }
  if (dateKey) { conds.push('date_key = ?'); params.push(String(dateKey)); }
  if (entryKind) { conds.push('entry_kind = ?'); params.push(String(entryKind)); }
  const rows = await query(
    `SELECT * FROM rojgar_entries WHERE ${conds.join(' AND ')} ORDER BY entry_date DESC, created_at DESC`,
    params,
    conn
  );
  return rows.map(mapRojgarEntry);
}

export async function findRojgarEntryById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM rojgar_entries WHERE id = ? AND user_id = ?' : 'SELECT * FROM rojgar_entries WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapRojgarEntry(await queryOne(sql, params, conn));
}

export async function findRojgarAttendanceByDateKey(userId, workerId, dateKey, conn = null) {
  return mapRojgarEntry(
    await queryOne(
      "SELECT * FROM rojgar_entries WHERE user_id = ? AND worker_id = ? AND date_key = ? AND entry_kind = 'ATTENDANCE' LIMIT 1",
      [String(userId), String(workerId), String(dateKey)],
      conn
    )
  );
}

export async function findRojgarOpeningEntry(userId, workerId, conn = null) {
  return mapRojgarEntry(
    await queryOne(
      "SELECT * FROM rojgar_entries WHERE user_id = ? AND worker_id = ? AND entry_kind = 'OPENING' LIMIT 1",
      [String(userId), String(workerId)],
      conn
    )
  );
}

export async function createRojgarEntry(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO rojgar_entries
      (id, user_id, worker_id, worker_name, entry_number, entry_date, date_key, entry_kind, type,
       attendance_status, base_wage, in_time, out_time, worked_hours, overtime_hours, overtime_amount,
       amount, payment_mode, account_id, account_name, reference_number, sync_to_books,
       linked_expense_id, linked_expense_number, note, created_by_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.workerId), trimmedStr(data.workerName), str(data.entryNumber),
      toMysqlDate(data.date || now), str(data.dateKey), str(data.entryKind), str(data.type),
      str(data.attendanceStatus), toNum(data.baseWage, 0), trimmedStr(data.inTime), trimmedStr(data.outTime),
      toNum(data.workedHours, 0), toNum(data.overtimeHours, 0), toNum(data.overtimeAmount, 0),
      toNum(data.amount, 0), str(data.paymentMode), str(data.accountId), trimmedStr(data.accountName),
      trimmedStr(data.referenceNumber), toTinyInt(data.syncToBooks, 0),
      str(data.linkedExpenseId), str(data.linkedExpenseNumber), trimmedStr(data.note), str(data.createdByName),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findRojgarEntryById(id, data.userId, conn);
}

export async function updateRojgarEntry(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const map = {
    workerName: ['worker_name', trimmedStr], date: ['entry_date', toMysqlDate], dateKey: ['date_key', str],
    entryKind: ['entry_kind', str], type: ['type', str], attendanceStatus: ['attendance_status', str],
    baseWage: ['base_wage', (v) => toNum(v, 0)], inTime: ['in_time', trimmedStr], outTime: ['out_time', trimmedStr],
    workedHours: ['worked_hours', (v) => toNum(v, 0)], overtimeHours: ['overtime_hours', (v) => toNum(v, 0)],
    overtimeAmount: ['overtime_amount', (v) => toNum(v, 0)], amount: ['amount', (v) => toNum(v, 0)],
    paymentMode: ['payment_mode', str], accountId: ['account_id', str], accountName: ['account_name', trimmedStr],
    referenceNumber: ['reference_number', trimmedStr], syncToBooks: ['sync_to_books', (v) => toTinyInt(v, 0)],
    linkedExpenseId: ['linked_expense_id', str], linkedExpenseNumber: ['linked_expense_number', str],
    note: ['note', trimmedStr]
  };
  const sets = [];
  const params = [];
  for (const [k, [col, fn]] of Object.entries(map)) {
    if (patch[k] !== undefined) { sets.push(`${col} = ?`); params.push(fn(patch[k])); }
  }
  if (sets.length > 0) {
    sets.push('updated_at = ?');
    params.push(toMysqlDate(new Date()));
    params.push(String(id), String(userId));
    await exec(`UPDATE rojgar_entries SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, conn);
  }
  return findRojgarEntryById(id, userId, conn);
}

export async function updateRojgarWorkerNameOnEntries(userId, workerId, workerName, conn = null) {
  await exec(
    'UPDATE rojgar_entries SET worker_name = ? WHERE user_id = ? AND worker_id = ?',
    [trimmedStr(workerName), String(userId), String(workerId)],
    conn
  );
}

export async function deleteRojgarEntryById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM rojgar_entries WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

export async function deleteRojgarEntriesByWorker(userId, workerId, conn = null) {
  const result = await exec('DELETE FROM rojgar_entries WHERE user_id = ? AND worker_id = ?', [String(userId), String(workerId)], conn);
  return Number(result?.affectedRows || 0);
}

// --- Rojgar Worker Documents ---

export function mapRojgarWorkerDocument(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    workerId: str(row.worker_id),
    kind: str(row.kind, 'OTHER'),
    name: str(row.name),
    fileName: str(row.file_name),
    mimeType: str(row.mime_type),
    dataUrl: str(row.data_url),
    s3Key: str(row.s3_key),
    storageProvider: str(row.storage_provider, 'inline'),
    size: toInt(row.size, 0),
    ...addTimestamps(row)
  };
}

export async function listRojgarWorkerDocuments(userId, workerId, conn = null) {
  const rows = await query(
    'SELECT * FROM rojgar_worker_documents WHERE user_id = ? AND worker_id = ? ORDER BY created_at DESC',
    [String(userId), String(workerId)],
    conn
  );
  return rows.map(mapRojgarWorkerDocument);
}

export async function findRojgarWorkerDocumentById(id, userId, workerId = null) {
  if (!isValidId(id)) return null;
  const conds = ['id = ?', 'user_id = ?'];
  const params = [String(id), String(userId)];
  if (workerId) { conds.push('worker_id = ?'); params.push(String(workerId)); }
  return mapRojgarWorkerDocument(
    await queryOne(`SELECT * FROM rojgar_worker_documents WHERE ${conds.join(' AND ')}`, params)
  );
}

export async function createRojgarWorkerDocument(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO rojgar_worker_documents
      (id, user_id, worker_id, kind, name, file_name, mime_type, data_url, s3_key, storage_provider, size, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.workerId), str(data.kind, 'OTHER'),
      trimmedStr(data.name), trimmedStr(data.fileName), trimmedStr(data.mimeType),
      str(data.dataUrl), trimmedStr(data.s3Key), str(data.storageProvider, 'inline'),
      Math.max(0, toInt(data.size, 0)), toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ]
  );
  return findRojgarWorkerDocumentById(id, data.userId, data.workerId);
}

export async function deleteRojgarWorkerDocumentById(id, userId, workerId = null) {
  if (!isValidId(id)) return false;
  const conds = ['id = ?', 'user_id = ?'];
  const params = [String(id), String(userId)];
  if (workerId) { conds.push('worker_id = ?'); params.push(String(workerId)); }
  const result = await exec(`DELETE FROM rojgar_worker_documents WHERE ${conds.join(' AND ')}`, params);
  return Number(result?.affectedRows || 0) > 0;
}

export async function deleteRojgarWorkerDocumentsByWorker(userId, workerId) {
  const docs = await listRojgarWorkerDocuments(userId, workerId);
  await exec('DELETE FROM rojgar_worker_documents WHERE user_id = ? AND worker_id = ?', [String(userId), String(workerId)]);
  return docs;
}

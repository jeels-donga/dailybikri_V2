import { exec, query, queryOne } from '../config/db.js';
import { ensureId, isValidId } from '../lib/ids.js';
import {
  addTimestamps,
  fromMysqlDate,
  parseJson,
  str,
  toBool,
  toInt,
  toJson,
  toMysqlDate,
  toNum,
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

// --- Financial Accounts ---

export function mapFinancialAccount(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    accountType: str(row.account_type),
    name: str(row.name),
    bankName: str(row.bank_name),
    accountNumber: str(row.account_number),
    ifscCode: str(row.ifsc_code),
    branchName: str(row.branch_name),
    bankAccountType: str(row.bank_account_type, 'CURRENT'),
    upiId: str(row.upi_id),
    upiProvider: str(row.upi_provider),
    linkedBankAccountId: str(row.linked_bank_account_id),
    openingBalance: toNum(row.opening_balance, 0),
    currentBalance: toNum(row.current_balance, 0),
    isDefault: toBool(row.is_default, false),
    status: str(row.status, 'ACTIVE'),
    notes: str(row.notes),
    ...addTimestamps(row)
  };
}

export async function listFinancialAccountsByUser(userId, conn = null) {
  const rows = await query(
    'SELECT * FROM financial_accounts WHERE user_id = ? ORDER BY account_type ASC, is_default DESC, name ASC',
    [String(userId)],
    conn
  );
  return rows.map(mapFinancialAccount);
}

export async function findFinancialAccountById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM financial_accounts WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM financial_accounts WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapFinancialAccount(await queryOne(sql, params, conn));
}

export async function clearDefaultFinancialAccounts(userId, accountType, conn = null) {
  await exec(
    'UPDATE financial_accounts SET is_default = 0 WHERE user_id = ? AND account_type = ?',
    [String(userId), String(accountType)],
    conn
  );
}

export async function createFinancialAccount(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO financial_accounts
      (id, user_id, account_type, name, bank_name, account_number, ifsc_code, branch_name, bank_account_type,
       upi_id, upi_provider, linked_bank_account_id, opening_balance, current_balance, is_default, status, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.accountType), trimmedStr(data.name),
      trimmedStr(data.bankName), trimmedStr(data.accountNumber), trimmedStr(data.ifscCode),
      trimmedStr(data.branchName), str(data.bankAccountType, 'CURRENT'),
      trimmedStr(data.upiId), trimmedStr(data.upiProvider), str(data.linkedBankAccountId),
      toNum(data.openingBalance, 0), toNum(data.currentBalance, toNum(data.openingBalance, 0)),
      toTinyInt(data.isDefault, 0), str(data.status, 'ACTIVE'), trimmedStr(data.notes),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findFinancialAccountById(id, data.userId, conn);
}

export async function updateFinancialAccount(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const map = {
    accountType: ['account_type', str], name: ['name', trimmedStr], bankName: ['bank_name', trimmedStr],
    accountNumber: ['account_number', trimmedStr], ifscCode: ['ifsc_code', trimmedStr],
    branchName: ['branch_name', trimmedStr], bankAccountType: ['bank_account_type', str],
    upiId: ['upi_id', trimmedStr], upiProvider: ['upi_provider', trimmedStr],
    linkedBankAccountId: ['linked_bank_account_id', str],
    openingBalance: ['opening_balance', (v) => toNum(v, 0)],
    currentBalance: ['current_balance', (v) => toNum(v, 0)],
    isDefault: ['is_default', (v) => toTinyInt(v, 0)],
    status: ['status', str], notes: ['notes', trimmedStr]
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
    await exec(`UPDATE financial_accounts SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, conn);
  }
  return findFinancialAccountById(id, userId, conn);
}

export async function deleteFinancialAccountById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM financial_accounts WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Cash/Bank Transactions ---

export function mapCashBankTransaction(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    entryNumber: str(row.entry_number),
    txnType: str(row.txn_type),
    direction: str(row.direction, 'IN'),
    date: fromMysqlDate(row.txn_date),
    amount: toNum(row.amount, 0),
    accountId: str(row.account_id),
    accountName: str(row.account_name),
    targetAccountId: str(row.target_account_id),
    targetAccountName: str(row.target_account_name),
    paymentMode: str(row.payment_mode, 'Cash'),
    partyName: str(row.party_name),
    category: str(row.category),
    referenceNumber: str(row.reference_number),
    notes: str(row.notes),
    createdByName: str(row.created_by_name),
    ...addTimestamps(row)
  };
}

export async function listCashBankTransactionsByUser(userId, conn = null) {
  const rows = await query(
    'SELECT * FROM cash_bank_transactions WHERE user_id = ? ORDER BY txn_date DESC, created_at DESC',
    [String(userId)],
    conn
  );
  return rows.map(mapCashBankTransaction);
}

export async function findCashBankTransactionById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM cash_bank_transactions WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM cash_bank_transactions WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapCashBankTransaction(await queryOne(sql, params, conn));
}

export async function createCashBankTransaction(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO cash_bank_transactions
      (id, user_id, entry_number, txn_type, direction, txn_date, amount, account_id, account_name,
       target_account_id, target_account_name, payment_mode, party_name, category, reference_number, notes, created_by_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.entryNumber), str(data.txnType), str(data.direction, 'IN'),
      toMysqlDate(data.date || now), toNum(data.amount, 0),
      str(data.accountId), trimmedStr(data.accountName), str(data.targetAccountId), trimmedStr(data.targetAccountName),
      trimmedStr(data.paymentMode, 'Cash'), trimmedStr(data.partyName), trimmedStr(data.category),
      trimmedStr(data.referenceNumber), trimmedStr(data.notes), str(data.createdByName),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findCashBankTransactionById(id, data.userId, conn);
}

export async function updateCashBankTransaction(id, userId, patch = {}) {
  if (!isValidId(id)) return null;
  const map = {
    txnType: ['txn_type', str], direction: ['direction', str], date: ['txn_date', toMysqlDate],
    amount: ['amount', (v) => toNum(v, 0)], accountId: ['account_id', str], accountName: ['account_name', trimmedStr],
    targetAccountId: ['target_account_id', str], targetAccountName: ['target_account_name', trimmedStr],
    paymentMode: ['payment_mode', trimmedStr], partyName: ['party_name', trimmedStr],
    category: ['category', trimmedStr], referenceNumber: ['reference_number', trimmedStr], notes: ['notes', trimmedStr]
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
    await exec(`UPDATE cash_bank_transactions SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params);
  }
  return findCashBankTransactionById(id, userId);
}

export async function deleteCashBankTransactionById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM cash_bank_transactions WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Daily Closings ---

const DEFAULT_DENOMS = { n2000: 0, n500: 0, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0, coins: 0 };

export function mapDailyClosing(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    dateKey: str(row.date_key),
    openingCash: toNum(row.opening_cash, 0),
    cashInTotal: toNum(row.cash_in_total, 0),
    cashOutTotal: toNum(row.cash_out_total, 0),
    expectedClosingCash: toNum(row.expected_closing_cash, 0),
    countedCash: toNum(row.counted_cash, 0),
    cashVariance: toNum(row.cash_variance, 0),
    denominations: { ...DEFAULT_DENOMS, ...(parseJson(row.denominations_json, {}) || {}) },
    openingBankTotal: toNum(row.opening_bank_total, 0),
    bankInTotal: toNum(row.bank_in_total, 0),
    bankOutTotal: toNum(row.bank_out_total, 0),
    closingBankTotal: toNum(row.closing_bank_total, 0),
    openingUpiTotal: toNum(row.opening_upi_total, 0),
    upiInTotal: toNum(row.upi_in_total, 0),
    upiOutTotal: toNum(row.upi_out_total, 0),
    closingUpiTotal: toNum(row.closing_upi_total, 0),
    totalClosingLiquidity: toNum(row.total_closing_liquidity, 0),
    status: str(row.status, 'CLOSED'),
    notes: str(row.notes),
    closedByName: str(row.closed_by_name),
    closedAt: fromMysqlDate(row.closed_at),
    ...addTimestamps(row)
  };
}

export async function listDailyClosingsByUser(userId) {
  const rows = await query('SELECT * FROM daily_closings WHERE user_id = ? ORDER BY date_key DESC', [String(userId)]);
  return rows.map(mapDailyClosing);
}

export async function findDailyClosingByDateKey(userId, dateKey) {
  return mapDailyClosing(
    await queryOne('SELECT * FROM daily_closings WHERE user_id = ? AND date_key = ?', [String(userId), String(dateKey)])
  );
}

export async function upsertDailyClosing(userId, dateKey, data) {
  const existing = await findDailyClosingByDateKey(userId, dateKey);
  const id = existing ? existing.id : ensureId(data.id);
  const now = new Date();
  const denoms = { ...DEFAULT_DENOMS, ...(data.denominations || {}) };
  await exec(
    `INSERT INTO daily_closings
      (id, user_id, date_key, opening_cash, cash_in_total, cash_out_total, expected_closing_cash,
       counted_cash, cash_variance, denominations_json, opening_bank_total, bank_in_total, bank_out_total,
       closing_bank_total, opening_upi_total, upi_in_total, upi_out_total, closing_upi_total,
       total_closing_liquidity, status, notes, closed_by_name, closed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       opening_cash = VALUES(opening_cash), cash_in_total = VALUES(cash_in_total),
       cash_out_total = VALUES(cash_out_total), expected_closing_cash = VALUES(expected_closing_cash),
       counted_cash = VALUES(counted_cash), cash_variance = VALUES(cash_variance),
       denominations_json = VALUES(denominations_json), opening_bank_total = VALUES(opening_bank_total),
       bank_in_total = VALUES(bank_in_total), bank_out_total = VALUES(bank_out_total),
       closing_bank_total = VALUES(closing_bank_total), opening_upi_total = VALUES(opening_upi_total),
       upi_in_total = VALUES(upi_in_total), upi_out_total = VALUES(upi_out_total),
       closing_upi_total = VALUES(closing_upi_total), total_closing_liquidity = VALUES(total_closing_liquidity),
       status = VALUES(status), notes = VALUES(notes), closed_by_name = VALUES(closed_by_name),
       closed_at = VALUES(closed_at), updated_at = VALUES(updated_at)`,
    [
      id, String(userId), str(dateKey),
      toNum(data.openingCash, 0), toNum(data.cashInTotal, 0), toNum(data.cashOutTotal, 0),
      toNum(data.expectedClosingCash, 0), toNum(data.countedCash, 0), toNum(data.cashVariance, 0),
      toJson(denoms), toNum(data.openingBankTotal, 0), toNum(data.bankInTotal, 0),
      toNum(data.bankOutTotal, 0), toNum(data.closingBankTotal, 0), toNum(data.openingUpiTotal, 0),
      toNum(data.upiInTotal, 0), toNum(data.upiOutTotal, 0), toNum(data.closingUpiTotal, 0),
      toNum(data.totalClosingLiquidity, 0), str(data.status, 'CLOSED'), trimmedStr(data.notes),
      str(data.closedByName), toMysqlDate(data.closedAt || now), toMysqlDate(now), toMysqlDate(now)
    ]
  );
  return findDailyClosingByDateKey(userId, dateKey);
}

export async function deleteDailyClosingById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM daily_closings WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}

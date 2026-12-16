import { exec, query, queryOne, withTransaction } from '../config/db.js';
import { ensureId, isValidId, newId } from '../lib/ids.js';
import {
  addTimestamps,
  buildInClause,
  fromMysqlDate,
  str,
  toBool,
  toInt,
  toMysqlDate,
  toNum,
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

// --- Ledger Accounts ---

export function mapLedgerAccount(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    code: str(row.code),
    name: str(row.name),
    accountType: str(row.account_type),
    subGroup: str(row.sub_group, 'General'),
    normalBalance: str(row.normal_balance, 'DEBIT'),
    openingBalance: toNum(row.opening_balance, 0),
    description: str(row.description),
    isSystem: toBool(row.is_system, false),
    status: str(row.status, 'ACTIVE'),
    ...addTimestamps(row)
  };
}

export async function listLedgerAccountsByUser(userId, conn = null) {
  const rows = await query(
    'SELECT * FROM ledger_accounts WHERE user_id = ? ORDER BY code ASC',
    [String(userId)],
    conn
  );
  return rows.map(mapLedgerAccount);
}

export async function countLedgerAccounts(userId) {
  const row = await queryOne('SELECT COUNT(*) AS cnt FROM ledger_accounts WHERE user_id = ?', [String(userId)]);
  return toInt(row?.cnt, 0);
}

export async function findLedgerAccountById(id, userId = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM ledger_accounts WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM ledger_accounts WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapLedgerAccount(await queryOne(sql, params));
}

export async function findLedgerAccountByCode(userId, code, { excludeId = null } = {}) {
  const clean = trimmedStr(code);
  if (!clean) return null;
  const params = [String(userId), clean];
  let exSql = '';
  if (excludeId && isValidId(excludeId)) { exSql = ' AND id <> ?'; params.push(String(excludeId)); }
  return mapLedgerAccount(
    await queryOne(`SELECT * FROM ledger_accounts WHERE user_id = ? AND code = ?${exSql} LIMIT 1`, params)
  );
}

export async function createLedgerAccount(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO ledger_accounts
      (id, user_id, code, name, account_type, sub_group, normal_balance, opening_balance, description, is_system, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), trimmedStr(data.code), trimmedStr(data.name),
      str(data.accountType), trimmedStr(data.subGroup, 'General'), str(data.normalBalance, 'DEBIT'),
      toNum(data.openingBalance, 0), trimmedStr(data.description),
      toTinyInt(data.isSystem, 0), str(data.status, 'ACTIVE'),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ]
  );
  return findLedgerAccountById(id, data.userId);
}

export async function updateLedgerAccount(id, userId, patch = {}) {
  if (!isValidId(id)) return null;
  const map = {
    code: ['code', trimmedStr], name: ['name', trimmedStr], accountType: ['account_type', str],
    subGroup: ['sub_group', trimmedStr], normalBalance: ['normal_balance', str],
    openingBalance: ['opening_balance', (v) => toNum(v, 0)],
    description: ['description', trimmedStr], isSystem: ['is_system', (v) => toTinyInt(v, 0)],
    status: ['status', str]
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
    await exec(`UPDATE ledger_accounts SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params);
  }
  return findLedgerAccountById(id, userId);
}

export async function deleteLedgerAccountById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM ledger_accounts WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Journal Entries ---

function mapJournalLine(row) {
  return {
    accountId: str(row.account_id),
    accountCode: str(row.account_code),
    accountName: str(row.account_name),
    accountType: str(row.account_type, 'EXPENSE'),
    debit: toNum(row.debit, 0),
    credit: toNum(row.credit, 0),
    description: str(row.description)
  };
}

function mapJournalEntryRow(row, lines = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    entryNumber: str(row.entry_number),
    date: fromMysqlDate(row.entry_date),
    narration: str(row.narration),
    referenceNumber: str(row.reference_number),
    lines,
    totalDebit: toNum(row.total_debit, 0),
    totalCredit: toNum(row.total_credit, 0),
    status: str(row.status, 'POSTED'),
    createdByName: str(row.created_by_name),
    ...addTimestamps(row)
  };
}

async function attachJournalLines(rows = [], conn = null) {
  if (!rows.length) return [];
  const inClause = buildInClause(rows.map((r) => str(r.id)));
  const lineRows = await query(
    `SELECT * FROM journal_entry_lines WHERE journal_entry_id IN ${inClause.sql} ORDER BY sort_order ASC`,
    inClause.params,
    conn
  );
  const map = new Map();
  for (const lr of lineRows) {
    const eid = str(lr.journal_entry_id);
    if (!map.has(eid)) map.set(eid, []);
    map.get(eid).push(mapJournalLine(lr));
  }
  return rows.map((r) => mapJournalEntryRow(r, map.get(str(r.id)) || []));
}

async function replaceJournalLines(entryId, lines = [], conn = null) {
  await exec('DELETE FROM journal_entry_lines WHERE journal_entry_id = ?', [String(entryId)], conn);
  for (let i = 0; i < (lines || []).length; i++) {
    const l = lines[i] || {};
    await exec(
      `INSERT INTO journal_entry_lines
        (id, journal_entry_id, sort_order, account_id, account_code, account_name, account_type, debit, credit, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(), String(entryId), i, str(l.accountId), trimmedStr(l.accountCode), trimmedStr(l.accountName),
        str(l.accountType, 'EXPENSE'), toNum(l.debit, 0), toNum(l.credit, 0), trimmedStr(l.description)
      ],
      conn
    );
  }
}

export async function listJournalEntriesByUser(userId, conn = null) {
  const rows = await query(
    'SELECT * FROM journal_entries WHERE user_id = ? ORDER BY entry_date DESC, created_at DESC',
    [String(userId)],
    conn
  );
  return attachJournalLines(rows, conn);
}

export async function findJournalEntryById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM journal_entries WHERE id = ? AND user_id = ?' : 'SELECT * FROM journal_entries WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params, conn);
  if (!row) return null;
  const [mapped] = await attachJournalLines([row], conn);
  return mapped;
}

export async function createJournalEntry(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  const run = async (txConn) => {
    await exec(
      `INSERT INTO journal_entries
        (id, user_id, entry_number, entry_date, narration, reference_number, total_debit, total_credit, status, created_by_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, String(data.userId), str(data.entryNumber), toMysqlDate(data.date || now),
        trimmedStr(data.narration), trimmedStr(data.referenceNumber),
        toNum(data.totalDebit, 0), toNum(data.totalCredit, 0),
        str(data.status, 'POSTED'), str(data.createdByName),
        toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
      ],
      txConn
    );
    await replaceJournalLines(id, data.lines || [], txConn);
    return findJournalEntryById(id, data.userId, txConn);
  };
  return conn ? run(conn) : withTransaction(run);
}

export async function updateJournalEntry(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const run = async (txConn) => {
    const sets = [];
    const params = [];
    const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
    if (patch.date !== undefined) add('entry_date', toMysqlDate(patch.date));
    if (patch.narration !== undefined) add('narration', trimmedStr(patch.narration));
    if (patch.referenceNumber !== undefined) add('reference_number', trimmedStr(patch.referenceNumber));
    if (patch.totalDebit !== undefined) add('total_debit', toNum(patch.totalDebit, 0));
    if (patch.totalCredit !== undefined) add('total_credit', toNum(patch.totalCredit, 0));
    if (patch.status !== undefined) add('status', str(patch.status));
    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(toMysqlDate(new Date()));
      params.push(String(id), String(userId));
      await exec(`UPDATE journal_entries SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, txConn);
    }
    if (patch.lines !== undefined) await replaceJournalLines(id, patch.lines, txConn);
    return findJournalEntryById(id, userId, txConn);
  };
  return conn ? run(conn) : withTransaction(run);
}

export async function deleteJournalEntryById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM journal_entries WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Account Notes (Debit / Credit Notes) ---

export function mapAccountNote(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    noteNumber: str(row.note_number),
    noteType: str(row.note_type),
    partyType: str(row.party_type),
    partyId: str(row.party_id),
    partyName: str(row.party_name),
    date: fromMysqlDate(row.note_date),
    referenceDocNumber: str(row.reference_doc_number),
    subTotal: toNum(row.sub_total, 0),
    gstRate: toNum(row.gst_rate, 0),
    taxAmount: toNum(row.tax_amount, 0),
    totalAmount: toNum(row.total_amount, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, false),
    reason: str(row.reason),
    notes: str(row.notes),
    adjustPartyLedger: toBool(row.adjust_party_ledger, true),
    status: str(row.status, 'ACTIVE'),
    createdByName: str(row.created_by_name),
    ...addTimestamps(row)
  };
}

export async function listAccountNotesByUser(userId, conn = null) {
  const rows = await query(
    'SELECT * FROM account_notes WHERE user_id = ? ORDER BY note_date DESC, created_at DESC',
    [String(userId)],
    conn
  );
  return rows.map(mapAccountNote);
}

export async function findAccountNoteById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM account_notes WHERE id = ? AND user_id = ?' : 'SELECT * FROM account_notes WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapAccountNote(await queryOne(sql, params, conn));
}

export async function createAccountNote(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO account_notes
      (id, user_id, note_number, note_type, party_type, party_id, party_name, note_date, reference_doc_number,
       sub_total, gst_rate, tax_amount, total_amount, is_tax_inclusive, reason, notes, adjust_party_ledger,
       status, created_by_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.noteNumber), str(data.noteType), str(data.partyType),
      str(data.partyId), trimmedStr(data.partyName), toMysqlDate(data.date || now),
      trimmedStr(data.referenceDocNumber), toNum(data.subTotal, 0), toNum(data.gstRate, 0),
      toNum(data.taxAmount, 0), toNum(data.totalAmount, 0), toTinyInt(data.isTaxInclusive, 0),
      trimmedStr(data.reason), trimmedStr(data.notes), toTinyInt(data.adjustPartyLedger, 1),
      str(data.status, 'ACTIVE'), str(data.createdByName),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findAccountNoteById(id, data.userId, conn);
}

export async function deleteAccountNoteById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM account_notes WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

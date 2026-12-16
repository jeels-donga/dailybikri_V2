import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import KhataEntry from '../server/models/KhataEntry.js';
import { selectKhataPaymentAccount } from '../server/utils/cashBankService.js';
import {
  formatKhataAccountOptionLabel,
  resolveKhataAccountSelection,
  resolveKhataPaymentChannel
} from '../shared/khataAutomation.js';
import {
  formatKhataAccountOptionLabel as mobileFormatKhataAccountOptionLabel,
  resolveKhataAccountSelection as mobileResolveKhataAccountSelection,
  resolveKhataPaymentChannel as mobileResolveKhataPaymentChannel
} from '../mobile/src/utils/khataAutomation.ts';
import {
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances
} from '../shared/cashBankAutomation.js';
import {
  buildUnifiedCashBankLedger as mobileBuildUnifiedCashBankLedger,
  computeCashBankAccountBalances as mobileComputeCashBankAccountBalances
} from '../mobile/src/utils/cashBankAutomation.ts';
import {
  buildAccountingLedger,
  computeGeneralLedger,
  computeTrialBalance
} from '../shared/accountingAutomation.js';
import {
  buildAccountingLedger as mobileBuildAccountingLedger,
  computeGeneralLedger as mobileComputeGeneralLedger,
  computeTrialBalance as mobileComputeTrialBalance
} from '../mobile/src/utils/accountingAutomation.ts';
import {
  ALL_SYNC_DOMAINS,
  resolveSyncDomainsForScope,
  resolveSyncDomainsForTab
} from '../src/utils/liveSync.js';
import {
  ALL_MOBILE_SYNC_DOMAINS,
  resolveSyncDomainsForTab as resolveMobileSyncDomainsForTab
} from '../mobile/src/utils/liveSync.ts';

test('Khata account selection pre-selects default bank/cash/upi and matches mobile identically', () => {
  const financialAccounts = [
    { id: 'bank_sbi', accountType: 'BANK', name: 'SBI Savings', bankName: 'State Bank', accountNumber: '1234567890', isDefault: false, status: 'ACTIVE' },
    { id: 'bank_hdfc', accountType: 'BANK', name: 'HDFC Current', bankName: 'HDFC Bank', accountNumber: '9876544321', isDefault: true, status: 'ACTIVE' },
    { id: 'bank_dead', accountType: 'BANK', name: 'Old Closed Bank', isDefault: false, status: 'INACTIVE' },
    { id: 'cash_main', accountType: 'CASH', name: 'Main Cash Counter', isDefault: true, status: 'ACTIVE' },
    { id: 'upi_gpay', accountType: 'UPI', name: 'Store GPay', upiId: 'store@okhdfc', upiProvider: 'Google Pay', isDefault: true, status: 'ACTIVE' }
  ];

  assert.equal(resolveKhataPaymentChannel('Cash'), 'CASH');
  assert.equal(resolveKhataPaymentChannel('Bank Transfer'), 'BANK');
  assert.equal(resolveKhataPaymentChannel('Card'), 'BANK');
  assert.equal(resolveKhataPaymentChannel('Cheque'), 'BANK');
  assert.equal(resolveKhataPaymentChannel('UPI'), 'UPI');
  assert.equal(mobileResolveKhataPaymentChannel('Bank Transfer'), 'BANK');

  const bankSelWeb = resolveKhataAccountSelection(financialAccounts, 'Bank Transfer');
  const bankSelMob = mobileResolveKhataAccountSelection(financialAccounts, 'Bank Transfer');
  assert.deepEqual(bankSelWeb, bankSelMob);
  assert.equal(bankSelWeb.channel, 'BANK');
  assert.equal(bankSelWeb.defaultAccountId, 'bank_hdfc');
  assert.deepEqual(
    bankSelWeb.accounts.map((a) => a.id),
    ['bank_hdfc', 'bank_sbi']
  );

  const label = formatKhataAccountOptionLabel(bankSelWeb.defaultAccount, 'BANK');
  const mobLabel = mobileFormatKhataAccountOptionLabel(bankSelMob.defaultAccount, 'BANK');
  assert.equal(label, mobLabel);
  assert.ok(label.includes('HDFC Current') && label.includes('4321'));

  const cashSelWeb = resolveKhataAccountSelection(financialAccounts, 'Cash');
  const cashSelMob = mobileResolveKhataAccountSelection(financialAccounts, 'Cash');
  assert.deepEqual(cashSelWeb, cashSelMob);
  assert.equal(cashSelWeb.defaultAccountId, 'cash_main');

  const upiSelWeb = resolveKhataAccountSelection(financialAccounts, 'UPI');
  assert.equal(upiSelWeb.defaultAccountId, 'upi_gpay');
});

test('selectKhataPaymentAccount routes Cash to Cash account and Bank to selected or default Bank', () => {
  const accounts = [
    { _id: 'cash_1', accountType: 'CASH', name: 'Main Cash Counter', isDefault: true, status: 'ACTIVE' },
    { _id: 'bank_1', accountType: 'BANK', name: 'SBI Current', isDefault: false, status: 'ACTIVE' },
    { _id: 'bank_2', accountType: 'BANK', name: 'ICICI Default', isDefault: true, status: 'ACTIVE' }
  ];

  const cashResolved = selectKhataPaymentAccount(accounts, { paymentMode: 'Cash' });
  assert.equal(cashResolved.channel, 'CASH');
  assert.equal(cashResolved.accountId, 'cash_1');
  assert.equal(cashResolved.accountName, 'Main Cash Counter');

  const bankDefaultResolved = selectKhataPaymentAccount(accounts, { paymentMode: 'Bank Transfer', paymentAccountId: '' });
  assert.equal(bankDefaultResolved.channel, 'BANK');
  assert.equal(bankDefaultResolved.accountId, 'bank_2');
  assert.equal(bankDefaultResolved.accountName, 'ICICI Default');

  const bankPlaceholderFallback = selectKhataPaymentAccount(accounts, { paymentMode: 'Bank Transfer', paymentAccountId: 'default-bank' });
  assert.equal(bankPlaceholderFallback.accountId, 'bank_2');

  const bankExplicitResolved = selectKhataPaymentAccount(accounts, { paymentMode: 'Bank Transfer', paymentAccountId: 'bank_1' });
  assert.equal(bankExplicitResolved.accountId, 'bank_1');
  assert.equal(bankExplicitResolved.accountName, 'SBI Current');
});

test('Khata Cash/Bank payments update Cash on Hand, Bank balance, Accounting ledger, and reverse on delete', () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const accounts = [
    { id: 'cash_main', accountType: 'CASH', name: 'Main Cash Counter', openingBalance: 1000, isDefault: true, status: 'ACTIVE', createdAt: '2026-12-01T00:00:00Z' },
    { id: 'bank_def', accountType: 'BANK', name: 'HDFC Current', openingBalance: 5000, isDefault: true, status: 'ACTIVE', createdAt: '2026-12-01T00:00:00Z' },
    { id: 'bank_sbi', accountType: 'BANK', name: 'SBI Savings', openingBalance: 2000, isDefault: false, status: 'ACTIVE', createdAt: '2026-12-01T00:00:00Z' }
  ];

  const invoices = [
    {
      id: 'inv_1',
      invoiceNumber: 'INV-501',
      status: 'FINAL',
      date: '2026-12-02T10:00:00Z',
      grandTotal: 2000,
      paymentMode: 'Udhaar',
      paidAmount: 0,
      dueAmount: 2000,
      customer: { id: 'cust_1', name: 'Patel Traders' }
    }
  ];

  const khataEntries = [
    // Manual DEBIT must NOT hit Cash/Bank
    {
      id: 'k_debit',
      customerId: 'cust_1',
      customerName: 'Patel Traders',
      date: '2026-12-02T11:00:00Z',
      type: 'DEBIT',
      amount: 500,
      note: 'Manual Udhaar'
    },
    // Invoice-linked CREDIT must NOT double-count Invoice collections
    {
      id: 'k_inv_link',
      customerId: 'cust_1',
      customerName: 'Patel Traders',
      date: '2026-12-03T10:00:00Z',
      type: 'CREDIT',
      amount: 300,
      referenceInvoice: 'INV-501',
      paymentMode: 'Cash',
      note: 'Invoice Partial'
    },
    // Legacy CREDIT without paymentMode must NOT distort balances
    {
      id: 'k_legacy',
      customerId: 'cust_1',
      customerName: 'Patel Traders',
      date: '2026-12-03T12:00:00Z',
      type: 'CREDIT',
      amount: 999,
      note: 'Old Payment'
    },
    // Khata Cash receipt -> +750 to Cash on Hand
    {
      id: 'k_cash_1',
      customerId: 'cust_1',
      customerName: 'Patel Traders',
      date: '2026-12-05T10:00:00Z',
      type: 'CREDIT',
      amount: 750,
      paymentMode: 'Cash',
      accountId: 'cash_main',
      accountName: 'Main Cash Counter',
      note: 'Cash collected'
    },
    // Khata Bank Transfer receipt to explicit SBI -> +600 to SBI Savings
    {
      id: 'k_bank_sbi',
      customerId: 'cust_1',
      customerName: 'Patel Traders',
      date: '2026-12-06T10:00:00Z',
      type: 'CREDIT',
      amount: 600,
      paymentMode: 'Bank Transfer',
      accountId: 'bank_sbi',
      accountName: 'SBI Savings',
      note: 'NEFT to SBI'
    },
    // Khata Cheque receipt without explicit accountId -> +400 to default HDFC Current
    {
      id: 'k_bank_def',
      customerId: 'cust_1',
      customerName: 'Patel Traders',
      date: '2026-12-07T10:00:00Z',
      type: 'CREDIT',
      amount: 400,
      paymentMode: 'Cheque',
      accountId: '',
      accountName: '',
      note: 'Cheque received'
    }
  ];

  const webLedger = buildUnifiedCashBankLedger({ accounts, invoices, khataEntries, now });
  const mobLedger = mobileBuildUnifiedCashBankLedger({ accounts, invoices, khataEntries, now });
  assert.deepEqual(webLedger, mobLedger);

  const webBal = computeCashBankAccountBalances({ accounts, chronological: webLedger.allChronological });
  const mobBal = mobileComputeCashBankAccountBalances({ accounts, chronological: mobLedger.allChronological });
  assert.deepEqual(webBal, mobBal);

  // Cash: 1000 + 750 = 1750; HDFC: 5000 + 400 = 5400; SBI: 2000 + 600 = 2600; Bank Total = 8000
  assert.equal(webBal.summary.cashInHand, 1750);
  assert.equal(webBal.summary.bankBalance, 8000);
  assert.equal(webBal.bankAccounts.find((b) => b.id === 'bank_hdfc' || b.id === 'bank_def')?.computedBalance, 5400);
  assert.equal(webBal.bankAccounts.find((b) => b.id === 'bank_sbi')?.computedBalance, 2600);

  // Deleting Cash receipt reverses Cash on Hand back to opening balance 1000
  const afterDelete = khataEntries.filter((k) => k.id !== 'k_cash_1');
  const afterDelLedger = buildUnifiedCashBankLedger({ accounts, invoices, khataEntries: afterDelete, now });
  const afterDelBal = computeCashBankAccountBalances({ accounts, chronological: afterDelLedger.allChronological });
  assert.equal(afterDelBal.summary.cashInHand, 1000);
  assert.equal(afterDelBal.summary.bankBalance, 8000);

  // Accounting Trial Balance + General Ledger check
  const webAcc = buildAccountingLedger({ financialAccounts: accounts, invoices, khataEntries });
  const mobAcc = mobileBuildAccountingLedger({ financialAccounts: accounts, invoices, khataEntries });
  assert.deepEqual(webAcc, mobAcc);

  const webTb = computeTrialBalance({ accounts: webAcc.accounts, vouchers: webAcc.vouchers, range: 'all' });
  const mobTb = mobileComputeTrialBalance({ accounts: mobAcc.accounts, vouchers: mobAcc.vouchers, range: 'all' });
  assert.deepEqual(webTb, mobTb);
  assert.equal(webTb.summary.isBalanced, true);
  assert.equal(webTb.summary.totalDebit, webTb.summary.totalCredit);

  const glCashWeb = computeGeneralLedger({ accounts: webAcc.accounts, vouchers: webAcc.vouchers, accountCode: '1010' });
  const glCashMob = mobileComputeGeneralLedger({ accounts: mobAcc.accounts, vouchers: mobAcc.vouchers, accountCode: '1010' });
  assert.deepEqual(glCashWeb, glCashMob);
  assert.equal(glCashWeb.summary.closingBalance, 1750);

  const glBankWeb = computeGeneralLedger({ accounts: webAcc.accounts, vouchers: webAcc.vouchers, accountCode: '1020' });
  assert.equal(glBankWeb.summary.closingBalance, 8000);

  const glArWeb = computeGeneralLedger({ accounts: webAcc.accounts, vouchers: webAcc.vouchers, accountCode: '1100' });
  // Receivable started 2000 from INV-501; Cash 750 + SBI 600 + Cheque 400 = 1750 collected -> 250 remaining
  assert.equal(glArWeb.summary.closingBalance, 250);
});

test('KhataEntry schema, API endpoints, liveSync, and Web+Mobile screens are wired properly', () => {
  assert.ok(KhataEntry.schema.path('paymentMode'));
  assert.ok(KhataEntry.schema.path('accountId'));
  assert.ok(KhataEntry.schema.path('accountName'));
  assert.ok(KhataEntry.schema.path('customerName'));

  assert.ok(ALL_SYNC_DOMAINS.includes('khataEntries'));
  assert.ok(ALL_MOBILE_SYNC_DOMAINS.includes('khataEntries'));
  assert.ok(resolveSyncDomainsForScope('khata').includes('khataEntries'));
  assert.ok(resolveSyncDomainsForScope('khata').includes('financialAccounts'));
  assert.ok(resolveSyncDomainsForTab('khata').includes('financialAccounts'));
  assert.ok(resolveMobileSyncDomainsForTab('khata').includes('financialAccounts'));
  assert.ok(resolveSyncDomainsForTab('cash-bank-book').includes('khataEntries'));
  assert.ok(resolveMobileSyncDomainsForTab('cash-bank-book').includes('khataEntries'));

  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
  const serverSrc = fs.readFileSync(path.join(root, 'server', 'index.js'), 'utf8');
  assert.ok(serverSrc.includes("app.get('/api/khata-entries'"));
  assert.ok(serverSrc.includes('resolveKhataPaymentAccountForUser'));
  assert.ok(serverSrc.includes('syncStoredAccountBalances(storeUserId)'));

  const webKhata = fs.readFileSync(path.join(root, 'src', 'components', 'KhataScreen.jsx'), 'utf8');
  assert.ok(webKhata.includes('resolveKhataAccountSelection'));
  assert.ok(webKhata.includes('paymentAccountId'));

  const mobileKhata = fs.readFileSync(path.join(root, 'mobile', 'src', 'screens', 'KhataScreen.tsx'), 'utf8');
  assert.ok(mobileKhata.includes('resolveKhataAccountSelection'));
  assert.ok(mobileKhata.includes('txAccountId'));
});

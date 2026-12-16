import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import PurchasePayment from '../server/models/PurchasePayment.js';
import Purchase from '../server/models/Purchase.js';
import SupplierLedgerEntry from '../server/models/SupplierLedgerEntry.js';
import { selectPaymentAccountForMode } from '../server/utils/cashBankService.js';
import {
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
  formatFinancialAccountOptionLabel,
  resolveFinancialAccountSelection,
  resolveSelectedAccountPayload
} from '../shared/cashBankAutomation.js';
import {
  buildUnifiedCashBankLedger as mobileBuildUnifiedCashBankLedger,
  computeCashBankAccountBalances as mobileComputeCashBankAccountBalances,
  formatFinancialAccountOptionLabel as mobileFormatFinancialAccountOptionLabel,
  resolveFinancialAccountSelection as mobileResolveFinancialAccountSelection,
  resolveSelectedAccountPayload as mobileResolveSelectedAccountPayload
} from '../mobile/src/utils/cashBankAutomation.ts';
import {
  buildAccountingLedger,
  computeTrialBalance
} from '../shared/accountingAutomation.js';
import {
  buildAccountingLedger as mobileBuildAccountingLedger,
  computeTrialBalance as mobileComputeTrialBalance
} from '../mobile/src/utils/accountingAutomation.ts';
import {
  resolveSyncDomainsForScope,
  resolveSyncDomainsForTab
} from '../src/utils/liveSync.js';
import { resolveSyncDomainsForTab as mobileResolveSyncDomainsForTab } from '../mobile/src/utils/liveSync.ts';

test('Supplier Bank/UPI/Cash account selector pre-selects default bank and matches mobile identically', () => {
  const financialAccounts = [
    { id: 'bank_icici', accountType: 'BANK', name: 'ICICI OD', bankName: 'ICICI', accountNumber: '77778888', isDefault: false, status: 'ACTIVE' },
    { id: 'bank_hdfc', accountType: 'BANK', name: 'HDFC Current', bankName: 'HDFC Bank', accountNumber: '11112222', isDefault: true, status: 'ACTIVE' },
    { id: 'bank_old', accountType: 'BANK', name: 'Closed Acct', isDefault: false, status: 'INACTIVE' },
    { id: 'cash_1', accountType: 'CASH', name: 'Main Cash Counter', isDefault: true, status: 'ACTIVE' },
    { id: 'upi_1', accountType: 'UPI', name: 'PhonePe Biz', upiId: 'biz@ybl', upiProvider: 'PhonePe', isDefault: true, status: 'ACTIVE' }
  ];

  const webBankSel = resolveFinancialAccountSelection(financialAccounts, 'Bank Transfer');
  const mobBankSel = mobileResolveFinancialAccountSelection(financialAccounts, 'Bank Transfer');
  assert.deepEqual(webBankSel, mobBankSel);
  assert.equal(webBankSel.channel, 'BANK');
  assert.equal(webBankSel.defaultAccountId, 'bank_hdfc');
  assert.deepEqual(webBankSel.accounts.map((a) => a.id), ['bank_hdfc', 'bank_icici']);

  const labelWeb = formatFinancialAccountOptionLabel(webBankSel.defaultAccount, 'BANK');
  const labelMob = mobileFormatFinancialAccountOptionLabel(mobBankSel.defaultAccount, 'BANK');
  assert.equal(labelWeb, labelMob);
  assert.ok(labelWeb.includes('HDFC Current') && labelWeb.includes('2222'));

  const payloadDefault = resolveSelectedAccountPayload(financialAccounts, 'Bank Transfer', '');
  const mobPayloadDefault = mobileResolveSelectedAccountPayload(financialAccounts, 'Bank Transfer', '');
  assert.deepEqual(payloadDefault, mobPayloadDefault);
  assert.equal(payloadDefault.paymentAccountId, 'bank_hdfc');
  assert.equal(payloadDefault.paymentAccountName, 'HDFC Current');

  const payloadExplicit = resolveSelectedAccountPayload(financialAccounts, 'Cheque', 'bank_icici');
  assert.equal(payloadExplicit.paymentAccountId, 'bank_icici');
  assert.equal(payloadExplicit.paymentAccountName, 'ICICI OD');

  const backendResolved = selectPaymentAccountForMode(financialAccounts, {
    paymentMode: 'Bank Transfer',
    paymentAccountId: 'bank_icici'
  });
  assert.equal(backendResolved.accountId, 'bank_icici');
  assert.equal(backendResolved.accountName, 'ICICI OD');
});

test('Supplier payments deduct from explicit vs default Bank account, update Accounting, and stay equal on Mobile', () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const accounts = [
    { id: 'cash_main', accountType: 'CASH', name: 'Main Cash', openingBalance: 5000, isDefault: true, status: 'ACTIVE', createdAt: '2026-12-01T00:00:00Z' },
    { id: 'bank_hdfc', accountType: 'BANK', name: 'HDFC Default', openingBalance: 30000, isDefault: true, status: 'ACTIVE', createdAt: '2026-12-01T00:00:00Z' },
    { id: 'bank_sbi', accountType: 'BANK', name: 'SBI Current', openingBalance: 12000, isDefault: false, status: 'ACTIVE', createdAt: '2026-12-01T00:00:00Z' }
  ];

  const purchases = [
    { id: 'pur_1', purchaseNumber: 'PUR-1', date: '2026-12-02T10:00:00Z', grandTotal: 15000, taxTotal: 0, status: 'UNPAID', supplier: { name: 'Rajan Corp' } }
  ];

  const purchasePayments = [
    {
      id: 'pp_1',
      paymentNumber: 'PPAY-1',
      date: '2026-12-04T10:00:00Z',
      method: 'Bank Transfer',
      accountId: 'bank_sbi',
      accountName: 'SBI Current',
      amount: 4000,
      supplierName: 'Rajan Corp'
    },
    {
      id: 'pp_2',
      paymentNumber: 'PPAY-2',
      date: '2026-12-05T10:00:00Z',
      method: 'Cheque',
      accountId: '',
      accountName: '',
      amount: 2500,
      supplierName: 'Rajan Corp'
    },
    {
      id: 'pp_3',
      paymentNumber: 'PPAY-3',
      date: '2026-12-06T10:00:00Z',
      method: 'Cash',
      accountId: 'cash_main',
      accountName: 'Main Cash',
      amount: 1000,
      supplierName: 'Rajan Corp'
    }
  ];

  const webLedger = buildUnifiedCashBankLedger({ accounts, purchases, purchasePayments, now });
  const mobLedger = mobileBuildUnifiedCashBankLedger({ accounts, purchases, purchasePayments, now });
  assert.deepEqual(webLedger, mobLedger);

  const webBal = computeCashBankAccountBalances({ accounts, chronological: webLedger.allChronological });
  const mobBal = mobileComputeCashBankAccountBalances({ accounts, chronological: mobLedger.allChronological });
  assert.deepEqual(webBal, mobBal);

  assert.equal(webBal.summary.cashInHand, 4000);
  assert.equal(webBal.bankAccounts.find((b) => b.id === 'bank_hdfc')?.computedBalance, 27500);
  assert.equal(webBal.bankAccounts.find((b) => b.id === 'bank_sbi')?.computedBalance, 8000);
  assert.equal(webBal.summary.bankBalance, 35500);

  const webAcc = buildAccountingLedger({ financialAccounts: accounts, purchases, purchasePayments });
  const mobAcc = mobileBuildAccountingLedger({ financialAccounts: accounts, purchases, purchasePayments });
  assert.deepEqual(webAcc, mobAcc);
  const tbWeb = computeTrialBalance({ accounts: webAcc.accounts, vouchers: webAcc.vouchers, range: 'all' });
  const tbMob = mobileComputeTrialBalance({ accounts: mobAcc.accounts, vouchers: mobAcc.vouchers, range: 'all' });
  assert.deepEqual(tbWeb, tbMob);
  assert.equal(tbWeb.summary.isBalanced, true);
});

test('PurchasePayment schemas, liveSync financialAccounts domains, and all 12 Supplier/Purchase UIs are wired', () => {
  assert.ok(PurchasePayment.schema.path('accountId'));
  assert.ok(PurchasePayment.schema.path('accountName'));
  assert.ok(Purchase.schema.path('paymentAccountId'));
  assert.ok(Purchase.schema.path('paymentAccountName'));
  assert.ok(SupplierLedgerEntry.schema.path('accountId'));
  assert.ok(SupplierLedgerEntry.schema.path('accountName'));

  for (const scope of ['purchases', 'purchasePayments', 'suppliers']) {
    assert.ok(resolveSyncDomainsForScope(scope).includes('financialAccounts'), `Missing financialAccounts in scope ${scope}`);
  }
  for (const tab of ['purchase-entry', 'purchase-invoices', 'purchase-payment', 'supplier-ledger', 'supplier-outstanding', 'supplier-payments']) {
    assert.ok(resolveSyncDomainsForTab(tab).includes('financialAccounts'), `Missing financialAccounts in web tab ${tab}`);
    assert.ok(mobileResolveSyncDomainsForTab(tab).includes('financialAccounts'), `Missing financialAccounts in mobile tab ${tab}`);
  }

  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
  for (const rel of [
    'src/components/PurchasePaymentScreen.jsx',
    'src/components/SupplierPaymentHistoryScreen.jsx',
    'src/components/SupplierLedgerScreen.jsx',
    'src/components/SupplierOutstandingScreen.jsx',
    'src/components/PurchaseInvoicesScreen.jsx',
    'src/components/PurchaseEntryScreen.jsx',
    'mobile/src/screens/PurchasePaymentScreen.tsx',
    'mobile/src/screens/SupplierPaymentHistoryScreen.tsx',
    'mobile/src/screens/SupplierLedgerScreen.tsx',
    'mobile/src/screens/SupplierOutstandingScreen.tsx',
    'mobile/src/screens/PurchaseInvoicesScreen.tsx',
    'mobile/src/screens/PurchaseEntryScreen.tsx'
  ]) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.match(content, /PaymentAccountSelector/, `${rel} must render PaymentAccountSelector`);
    assert.match(content, /paymentAccountId/, `${rel} must submit paymentAccountId`);
  }
});

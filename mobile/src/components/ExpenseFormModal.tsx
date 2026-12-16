import React, { useEffect, useMemo, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import type { Expense, ExpenseCategory, FinancialAccount, Supplier } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { useResponsive } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatIndianCurrency, getTodayStr } from '../utils/formatters';
import {
  EXPENSE_PAYMENT_MODES,
  computeExpenseBreakdown,
  formatExpenseIsoDate,
} from '../utils/expenseAutomation';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { PendingAttachment, uploadPendingAttachments } from '../utils/attachments';
import PaymentAccountSelector from './PaymentAccountSelector';
import AttachmentManager from './AttachmentManager';
import {
  DatePickerField,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  ThemedButton,
} from './UIPrimitives';

export interface ExpenseFormModalProps {
  visible: boolean;
  editingExpense?: Expense | null;
  categories: ExpenseCategory[];
  suppliers?: Supplier[];
  financialAccounts?: FinancialAccount[];
  onClose: () => void;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}

const EMPTY_FORM = {
  title: '',
  categoryId: '',
  categoryName: 'General',
  vendorName: '',
  supplierId: '',
  date: getTodayStr(),
  amount: '',
  gstRate: '0',
  isTaxInclusive: false,
  paymentMode: 'Cash',
  accountId: '',
  paymentStatus: 'PAID' as 'PAID' | 'PENDING' | 'PARTIAL',
  paidAmount: '',
  referenceNumber: '',
  notes: '',
};

export default function ExpenseFormModal({
  visible,
  editingExpense = null,
  categories,
  suppliers = [],
  financialAccounts = [],
  onClose,
  onShowToast,
}: ExpenseFormModalProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const notify = onShowToast ?? (() => {});

  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setPendingAttachments([]);
    if (editingExpense) {
      setForm({
        title: editingExpense.title || '',
        categoryId: editingExpense.categoryId || '',
        categoryName: editingExpense.categoryName || 'General',
        vendorName: editingExpense.vendorName || '',
        supplierId: editingExpense.supplierId || '',
        date: formatExpenseIsoDate(editingExpense.date || editingExpense.createdAt || new Date()),
        amount: String(editingExpense.amount ?? editingExpense.totalAmount ?? ''),
        gstRate: String(editingExpense.gstRate || 0),
        isTaxInclusive: Boolean(editingExpense.isTaxInclusive),
        paymentMode: editingExpense.paymentMode || 'Cash',
        accountId: editingExpense.accountId || '',
        paymentStatus: (editingExpense.paymentStatus || 'PAID') as 'PAID' | 'PENDING' | 'PARTIAL',
        paidAmount:
          editingExpense.paidAmount !== undefined ? String(editingExpense.paidAmount) : '',
        referenceNumber: editingExpense.referenceNumber || '',
        notes: editingExpense.notes || '',
      });
    } else {
      const firstCat = (categories || [])[0];
      setForm({
        ...EMPTY_FORM,
        categoryId: firstCat ? String(firstCat.id || firstCat._id || '') : '',
        categoryName: firstCat?.name || 'General',
        date: getTodayStr(),
      });
    }
  }, [visible, editingExpense, categories]);

  const breakdown = useMemo(
    () =>
      computeExpenseBreakdown({
        amount: form.amount,
        gstRate: form.gstRate,
        isTaxInclusive: form.isTaxInclusive,
        paidAmount: form.paymentStatus === 'PARTIAL' ? form.paidAmount : undefined,
        paymentStatus: form.paymentStatus,
      }),
    [form.amount, form.gstRate, form.isTaxInclusive, form.paymentStatus, form.paidAmount]
  );

  const handleSave = async () => {
    if (!form.title.trim() || breakdown.totalAmount <= 0) {
      notify('error', t('Title and valid amount > 0 are required.'));
      return;
    }
    if (editingExpense && isOptimisticRecord(editingExpense)) {
      notify('error', t('Could not save expense.'));
      return;
    }

    const editingTarget = editingExpense;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const paymentAccount = resolveSelectedAccountPayload(
      financialAccounts,
      form.paymentMode,
      form.accountId
    );
    const payload = {
      title: form.title.trim(),
      categoryId: form.categoryId,
      categoryName: form.categoryName,
      vendorName: form.vendorName.trim(),
      supplierId: form.supplierId,
      date: form.date,
      amount: Number(form.amount) || 0,
      gstRate: Number(form.gstRate) || 0,
      isTaxInclusive: form.isTaxInclusive,
      paymentMode: form.paymentMode,
      accountId: paymentAccount.paymentAccountId,
      accountName: paymentAccount.paymentAccountName,
      paymentStatus: form.paymentStatus,
      paidAmount: form.paymentStatus === 'PARTIAL' ? Number(form.paidAmount) || 0 : undefined,
      referenceNumber: form.referenceNumber.trim(),
      notes: form.notes.trim(),
    };
    const tempExpense: Expense =
      isEdit && editingTarget
        ? {
            ...editingTarget,
            ...payload,
            id,
            _id: editingTarget._id || id,
            baseAmount: breakdown.baseAmount,
            gstAmount: breakdown.gstAmount,
            totalAmount: breakdown.totalAmount,
            paidAmount: breakdown.paidAmount,
            dueAmount: breakdown.dueAmount,
            updatedAt: new Date().toISOString(),
          }
        : {
            ...payload,
            id: createOptimisticId('exp'),
            expenseNumber: 'EXP-PENDING',
            baseAmount: breakdown.baseAmount,
            gstAmount: breakdown.gstAmount,
            totalAmount: breakdown.totalAmount,
            paidAmount: breakdown.paidAmount,
            dueAmount: breakdown.dueAmount,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };

    onClose();
    setSaving(false);
    notify('success', isEdit ? t('Expense updated.') : t('Expense added.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'expenses',
              targetId: id,
              patch: tempExpense as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { expense?: Expense } | undefined)?.expense,
            }
          : {
              type: 'create',
              domain: 'expenses',
              tempItem: tempExpense as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { expense?: Expense } | undefined)?.expense,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; expense?: Expense; message?: string; error?: string }>(
          isEdit ? `/api/expenses/${id}` : '/api/expenses',
          {
            method: isEdit ? 'PUT' : 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'expenses',
      errorMessage: t('Could not save expense.'),
      silentGlobalError: true,
      onCommit: (data: unknown) => {
        const saved = (data as { expense?: Expense } | undefined)?.expense;
        const savedId = (saved ? getEntityId(saved) : '') || id;
        if (savedId && pendingAttachments.length > 0) {
          void uploadPendingAttachments({
            parentType: 'EXPENSE',
            parentId: savedId,
            items: pendingAttachments,
          });
        }
      },
      onRollback: (msg) => {
        notify('error', msg || t('Network error saving expense.'));
      },
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardModalOverlay
        style={[
          styles.modalBackdrop,
          r.isTabletOrDesktop
            ? { justifyContent: 'center', alignItems: 'center', padding: 16 }
            : undefined,
        ]}
      >
        <View
          style={[
            styles.modalCard,
            r.isTabletOrDesktop ? [r.modalCardStyle(true), { borderRadius: 16 }] : undefined,
            { backgroundColor: tokens.card, borderColor: tokens.border },
          ]}
        >
          <ModalHeader
            title={
              editingExpense
                ? t('Edit {{number}}', { number: editingExpense.expenseNumber })
                : t('Add Expense')
            }
            subtitle={t('Expense category, GST slab & payment status')}
            onClose={onClose}
          />
          <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
            <LabeledInput
              label={t('Title / Description')}
              required
              placeholder={t('e.g. Electricity Bill, Tea & Pantry...')}
              value={form.title}
              onChangeText={(v) => setForm((f) => ({ ...f, title: v }))}
            />

            <View>
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                {t('Category')}
              </Text>
              <HorizontalChips
                options={(categories || []).map((c) => ({
                  id: String(c.id || c._id || c.name),
                  label: c.name,
                }))}
                selected={form.categoryId || form.categoryName}
                onSelect={(id) => {
                  const cat = (categories || []).find(
                    (c) => String(c.id || c._id) === id || c.name === id
                  );
                  setForm((f) => ({
                    ...f,
                    categoryId: cat ? String(cat.id || cat._id) : '',
                    categoryName: cat ? cat.name : id,
                  }));
                }}
              />
            </View>

            <View style={styles.twoCol}>
              <DatePickerField
                label={t('Date')}
                value={form.date}
                onChange={(v) => setForm((f) => ({ ...f, date: v }))}
                containerStyle={{ flex: 1 }}
              />
              <LabeledInput
                label={t('Amount (₹)')}
                required
                keyboardType="numeric"
                placeholder="0.00"
                value={form.amount}
                onChangeText={(v) => setForm((f) => ({ ...f, amount: v }))}
                containerStyle={{ flex: 1 }}
              />
            </View>

            <View>
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                {t('GST Rate')}
              </Text>
              <HorizontalChips
                options={[0, 5, 12, 18, 28].map((g) => ({
                  id: String(g),
                  label: t('{{rate}}% GST', { rate: g }),
                }))}
                selected={form.gstRate}
                onSelect={(id) => setForm((f) => ({ ...f, gstRate: id }))}
              />
            </View>

            <View>
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                {t('Payment Mode')}
              </Text>
              <HorizontalChips
                options={EXPENSE_PAYMENT_MODES.map((m) => ({ id: m, label: t(m) }))}
                selected={form.paymentMode}
                onSelect={(id) => setForm((f) => ({ ...f, paymentMode: id }))}
              />
              <View style={{ marginTop: 8 }}>
                <PaymentAccountSelector
                  financialAccounts={financialAccounts}
                  paymentMode={form.paymentMode}
                  accountId={form.accountId}
                  onChangeAccountId={(accId) => setForm((f) => ({ ...f, accountId: accId }))}
                  showCashSummary={false}
                />
              </View>
            </View>

            <View>
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                {t('Payment Status')}
              </Text>
              <HorizontalChips
                options={[
                  { id: 'PAID', label: t('Paid') },
                  { id: 'PENDING', label: t('Pending') },
                  { id: 'PARTIAL', label: t('Partial') },
                ]}
                selected={form.paymentStatus}
                onSelect={(id) =>
                  setForm((f) => ({
                    ...f,
                    paymentStatus: id as 'PAID' | 'PENDING' | 'PARTIAL',
                  }))
                }
              />
            </View>

            {form.paymentStatus === 'PARTIAL' ? (
              <LabeledInput
                label={t('Paid Now (₹)')}
                keyboardType="numeric"
                value={form.paidAmount}
                onChangeText={(v) => setForm((f) => ({ ...f, paidAmount: v }))}
              />
            ) : null}

            <LabeledInput
              label={t('Paid To / Vendor')}
              placeholder={t('Payee or Supplier name')}
              value={form.vendorName}
              onChangeText={(v) => setForm((f) => ({ ...f, vendorName: v }))}
            />

            {suppliers.length > 0 ? (
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                  {t('Link Supplier (Optional)')}
                </Text>
                <HorizontalChips
                  options={[
                    { id: '', label: t('Direct') },
                    ...suppliers.map((s) => ({ id: String(s.id || s._id), label: s.name })),
                  ]}
                  selected={form.supplierId}
                  onSelect={(sid) => {
                    const sup = suppliers.find((s) => String(s.id || s._id) === sid);
                    setForm((f) => ({
                      ...f,
                      supplierId: sid,
                      vendorName: sup ? sup.name : f.vendorName,
                    }));
                  }}
                />
              </View>
            ) : null}

            <LabeledInput
              label={t('Reference / Bill No.')}
              placeholder={t('UTR / Receipt #')}
              value={form.referenceNumber}
              onChangeText={(v) => setForm((f) => ({ ...f, referenceNumber: v }))}
            />

            <LabeledInput
              label={t('Notes')}
              multiline
              placeholder={t('Optional audit note')}
              value={form.notes}
              onChangeText={(v) => setForm((f) => ({ ...f, notes: v }))}
            />

            <AttachmentManager
              parentType="EXPENSE"
              parentId={editingExpense ? getEntityId(editingExpense) : ''}
              pending={pendingAttachments}
              onPendingChange={setPendingAttachments}
              onShowToast={notify}
            />

            <View
              style={[
                styles.previewBox,
                { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
              ]}
            >
              <Text style={{ fontSize: 12, color: tokens.textSecondary }}>
                {t('Base ₹{{base}} + GST ₹{{gst}}', {
                  base: formatIndianCurrency(breakdown.baseAmount),
                  gst: formatIndianCurrency(breakdown.gstAmount),
                })}
              </Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.text }}>
                {t('Total ₹{{total}}', { total: formatIndianCurrency(breakdown.totalAmount) })}
              </Text>
            </View>

            <View style={styles.twoCol}>
              <ThemedButton
                title={t('Cancel')}
                variant="secondary"
                onPress={onClose}
                style={{ flex: 1 }}
              />
              <ThemedButton
                title={editingExpense ? t('Update Expense') : t('Save Expense')}
                loading={saving}
                onPress={handleSave}
                style={{ flex: 1 }}
              />
            </View>
          </KeyboardAwareScrollView>
        </View>
      </KeyboardModalOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  twoCol: { flexDirection: 'row', gap: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: {
    maxHeight: '92%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalBody: { padding: 14, gap: 10, paddingBottom: 28 },
  sectionLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
  previewBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderWidth: 1,
    borderRadius: 10,
  },
});

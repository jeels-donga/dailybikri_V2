import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Expense, ExpenseCategory } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatIndianCurrency } from '../utils/formatters';
import {
  EXPENSE_CATEGORY_COLORS,
  computeExpenseCategorySummary,
} from '../utils/expenseAutomation';
import {
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { matchesMultiFilter } from '../utils/filterUtils';

export interface ExpenseCategoriesScreenProps {
  expenses: Expense[];
  categories: ExpenseCategory[];
  onRefresh: () => Promise<void>;
  onOpenCategoryExpenses: (category: ExpenseCategory) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const EMPTY_FORM = {
  name: '',
  color: '#4f46e5',
  description: '',
  monthlyBudget: '',
  isTaxDeductible: true,
  status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
};

export default function ExpenseCategoriesScreen({
  expenses,
  categories,
  onRefresh,
  onOpenCategoryExpenses,
  onShowToast,
}: ExpenseCategoriesScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2, 3);
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<ExpenseCategory | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);

  const [deletingCat, setDeletingCat] = useState<ExpenseCategory | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [modeFlags, setModeFlags] = useState<string[]>([]);

  const summary = useMemo(
    () => computeExpenseCategorySummary({ expenses, categories }),
    [expenses, categories]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (summary.rows || []).filter((row) => {
      const rowStatus = row.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      if (!matchesMultiFilter(statusFilter, rowStatus)) return false;
      if (modeFlags.includes('OVER_BUDGET') && !(row.monthlyBudget > 0 && row.budgetUtilizationPct > 100)) {
        return false;
      }
      if (modeFlags.includes('TAX_DEDUCTIBLE') && row.isTaxDeductible === false) {
        return false;
      }
      if (!q) return true;
      return (
        (row.name || '').toLowerCase().includes(q) ||
        (row.description || '').toLowerCase().includes(q)
      );
    });
  }, [summary.rows, search, statusFilter, modeFlags]);

  const openAdd = () => {
    setEditingCat(null);
    setForm({ ...EMPTY_FORM });
    setModalOpen(true);
  };

  const openEdit = (cat: ExpenseCategory) => {
    setEditingCat(cat);
    setForm({
      name: cat.name || '',
      color: cat.color || '#4f46e5',
      description: cat.description || '',
      monthlyBudget: cat.monthlyBudget && cat.monthlyBudget > 0 ? String(cat.monthlyBudget) : '',
      isTaxDeductible: cat.isTaxDeductible !== false,
      status: cat.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      onShowToast('error', t('Category name is required.'));
      return;
    }
    if (editingCat && isOptimisticRecord(editingCat)) {
      onShowToast('error', t('Could not save category.'));
      return;
    }

    const editingTarget = editingCat;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      name: form.name.trim(),
      color: form.color,
      description: form.description.trim(),
      monthlyBudget: Math.max(0, Number(form.monthlyBudget) || 0),
      isTaxDeductible: form.isTaxDeductible,
      status: form.status,
    };
    const tempCat: ExpenseCategory = isEdit && editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          updatedAt: new Date().toISOString(),
        }
      : {
          ...payload,
          id: createOptimisticId('expcat'),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', isEdit ? t('Category updated.') : t('Category created.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'expenseCategories',
              targetId: id,
              patch: tempCat as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { category?: ExpenseCategory } | undefined)?.category,
            }
          : {
              type: 'create',
              domain: 'expenseCategories',
              tempItem: tempCat as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { category?: ExpenseCategory } | undefined)?.category,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; category?: ExpenseCategory; message?: string }>(
          isEdit ? `/api/expense-categories/${id}` : '/api/expense-categories',
          {
            method: isEdit ? 'PUT' : 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'expenses',
      errorMessage: t('Could not save category.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not save category.'));
      },
    });
  };

  const handleDelete = async () => {
    if (!deletingCat) return;
    setDeleting(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/expense-categories/${deletingCat.id || deletingCat._id}`,
        { method: 'DELETE' }
      );
      if (res.ok && data.success) {
        onShowToast('success', t('Category deleted.'));
        setDeletingCat(null);
        await onRefresh();
      } else {
        onShowToast('error', data.message || t('Delete failed.'));
      }
    } catch {
      onShowToast('error', t('Network error.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const kpiWrap = r.isTabletOrDesktop ? { flex: 1, minWidth: 135, width: undefined } : undefined;
  return (
    <View style={styles.root}>
      <FlatList
        key={`ecat-${cardCols}`}
        numColumns={cardCols}
        data={filteredRows}
        keyExtractor={(item) => item.id || item.name}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListHeaderComponent={
          <Card style={{ gap: 10 }}>
            <View style={[styles.headerRow, { flexWrap: 'wrap' }]}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <Text style={[styles.title, { color: tokens.text }]}>{t('Expense Categories')}</Text>
                <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                  {t('Manage cost heads & monthly budget limits')}
                </Text>
              </View>
              <ThemedButton title="Add" icon="add-circle-outline" compact onPress={openAdd} />
            </View>

            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Active')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>{summary.summary.activeCategories}</Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Month Spend')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(summary.summary.currentMonthSpend, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.amberText }]}>{t('Budget Cap')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.amberText }]}>
                  ₹{formatIndianCurrency(summary.summary.totalBudget, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Over Budget')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.roseText }]}>{summary.summary.overBudgetCount}</Text>
              </View>
            </View>

            <LabeledInput
              value={search}
              onChangeText={setSearch}
              leftIcon="search-outline"
              placeholder={t('Search category name or description...')}
            />
            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All Status') },
                { id: 'ACTIVE', label: t('ACTIVE') },
                { id: 'INACTIVE', label: t('INACTIVE') },
              ]}
              selectedValues={statusFilter}
              onSelectValues={setStatusFilter}
            />
            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All') },
                { id: 'OVER_BUDGET', label: t('Over Budget') },
                { id: 'TAX_DEDUCTIBLE', label: t('Tax-Deductible') },
              ]}
              selectedValues={modeFlags}
              onSelectValues={setModeFlags}
            />
          </Card>
        }
        renderItem={({ item }) => {
          const orig = (categories || []).find(
            (c) => String(c.id || c._id) === String(item.id) || c.name === item.name
          );
          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                <View style={styles.rowTop}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <View style={[styles.dot, { backgroundColor: item.color || '#4f46e5' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.catName, { color: tokens.text }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={[styles.catMeta, { color: tokens.textMuted }]} numberOfLines={1}>
                        {item.description || (item.isTaxDeductible ? 'Tax-deductible' : 'Non-deductible')}
                      </Text>
                    </View>
                  </View>
                  <Badge
                    label={item.status === 'INACTIVE' ? t('INACTIVE') : t('ACTIVE')}
                    tone={item.status === 'INACTIVE' ? 'neutral' : 'emerald'}
                  />
                </View>

                <View style={[styles.statsStrip, { flexWrap: 'wrap', gap: 6, backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>
                    {t('This Month: ₹{{amount}}', { amount: formatIndianCurrency(item.currentMonthAmount, 0) })}
                  </Text>
                  <Text style={{ fontSize: 11, color: tokens.textSecondary }}>
                    {t('Total ({{count}}): ₹{{amount}}', {
                      count: item.periodCount,
                      amount: formatIndianCurrency(item.periodAmount, 0),
                    })}
                  </Text>
                </View>

                {item.monthlyBudget > 0 ? (
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: item.isOverBudget ? tokens.roseText : tokens.emeraldText,
                    }}
                  >
                    {t('Budget: ₹{{amount}} ({{pct}}% used)', {
                      amount: formatIndianCurrency(item.monthlyBudget, 0),
                      pct: item.budgetUtilizationPct,
                    })}
                  </Text>
                ) : null}

                <View style={styles.actionRow}>
                  {orig ? (
                    <TouchableOpacity
                      onPress={() => onOpenCategoryExpenses(orig)}
                      style={[styles.pillBtn, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.blueText }}>{t('Vouchers')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {orig ? (
                    <TouchableOpacity
                      onPress={() => openEdit(orig)}
                      style={[styles.pillBtn, { backgroundColor: tokens.cardSecondary, borderColor: tokens.borderStrong }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Edit')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {orig ? (
                    <TouchableOpacity
                      onPress={() => setDeletingCat(orig)}
                      style={[styles.pillBtn, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Delete')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </Card>
            </View>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            icon="pricetag-outline"
            title={t('No categories')}
            subtitle={t('Add an expense category to group and budget spend')}
          />
        }
        showsVerticalScrollIndicator={false}
      />

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardModalOverlay
          style={[
            styles.modalBackdrop,
            r.isTabletOrDesktop ? { justifyContent: 'center', alignItems: 'center', padding: 16 } : undefined,
          ]}
        >
          <View
            style={[
              styles.modalCard,
              r.isTabletOrDesktop ? [r.modalCardStyle(false), { borderRadius: 16 }] : undefined,
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={editingCat ? t('Edit Category') : t('Add Expense Category')}
              onClose={() => setModalOpen(false)}
            />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput
                label={t('Category Name')}
                required
                placeholder={t('e.g. Fuel & Delivery')}
                value={form.name}
                onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
              />
              <LabeledInput
                label={t('Monthly Budget (₹)')}
                keyboardType="numeric"
                placeholder={t('0 = No cap')}
                value={form.monthlyBudget}
                onChangeText={(v) => setForm((f) => ({ ...f, monthlyBudget: v }))}
              />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Tag Color')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {EXPENSE_CATEGORY_COLORS.map((hex) => (
                    <TouchableOpacity
                      key={hex}
                      onPress={() => setForm((f) => ({ ...f, color: hex }))}
                      style={[
                        styles.swatch,
                        { backgroundColor: hex },
                        form.color === hex && { borderWidth: 3, borderColor: tokens.text },
                      ]}
                    />
                  ))}
                </View>
              </View>
              <LabeledInput
                label={t('Description')}
                placeholder={t('Optional note')}
                value={form.description}
                onChangeText={(v) => setForm((f) => ({ ...f, description: v }))}
              />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Status')}</Text>
                <HorizontalChips
                  options={[
                    { id: 'ACTIVE', label: t('Active') },
                    { id: 'INACTIVE', label: t('Inactive') },
                  ]}
                  selected={form.status}
                  onSelect={(id) => setForm((f) => ({ ...f, status: id as 'ACTIVE' | 'INACTIVE' }))}
                />
              </View>
              <View style={styles.twoCol}>
                <ThemedButton title={t('Cancel')} variant="secondary" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
                <ThemedButton title={t('Save')} loading={saving} onPress={handleSave} style={{ flex: 1 }} />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingCat)}
        title={t('Delete Category')}
        message={t('Remove category "{{name}}"?', { name: deletingCat?.name || '' })}
        confirmLabel={t('Delete')}
        confirmVariant="danger"
        loading={deleting}
        onCancel={() => setDeletingCat(null)}
        onConfirm={handleDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { padding: 12, paddingBottom: 28, gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kpiBox: { width: '48.5%', borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  catName: { fontSize: 14, fontWeight: '800' },
  catMeta: { fontSize: 11 },
  statsStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  actionRow: { flexDirection: 'row', gap: 6 },
  pillBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: {
    maxHeight: '88%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalBody: { padding: 14, gap: 10, paddingBottom: 28 },
  sectionLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
  swatch: { width: 26, height: 26, borderRadius: 13 },
  twoCol: { flexDirection: 'row', gap: 8 },
});

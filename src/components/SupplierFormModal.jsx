import React, { useState, useEffect } from 'react';
import { LuX, LuBuilding2, LuLoaderCircle } from 'react-icons/lu';
import { PAYMENT_TERM_OPTIONS } from '../../shared/invoiceAutomation';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const EMPTY_FORM = {
  name: '',
  companyName: '',
  contactPerson: '',
  phone: '',
  altPhone: '',
  email: '',
  gstin: '',
  pan: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  paymentTerms: 'Due on Receipt',
  creditLimit: '',
  bankName: '',
  accountNumber: '',
  ifscCode: '',
  upiId: '',
  status: 'ACTIVE',
  openingBalance: '',
  notes: ''
};

export default function SupplierFormModal({
  isOpen,
  editingSupplier = null,
  token,
  onClose,
  onSaved,
  onError
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const [form, setForm] = useState(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingSupplier) {
      setForm({
        name: editingSupplier.name || '',
        companyName: editingSupplier.companyName || '',
        contactPerson: editingSupplier.contactPerson || '',
        phone: editingSupplier.phone || '',
        altPhone: editingSupplier.altPhone || '',
        email: editingSupplier.email || '',
        gstin: editingSupplier.gstin || '',
        pan: editingSupplier.pan || '',
        address: editingSupplier.address || '',
        city: editingSupplier.city || '',
        state: editingSupplier.state || '',
        pincode: editingSupplier.pincode || '',
        paymentTerms: editingSupplier.paymentTerms || 'Due on Receipt',
        creditLimit: editingSupplier.creditLimit > 0 ? String(editingSupplier.creditLimit) : '',
        bankName: editingSupplier.bankName || '',
        accountNumber: editingSupplier.accountNumber || '',
        ifscCode: editingSupplier.ifscCode || '',
        upiId: editingSupplier.upiId || '',
        status: editingSupplier.status || 'ACTIVE',
        openingBalance: editingSupplier.openingBalance > 0 ? String(editingSupplier.openingBalance) : '',
        notes: editingSupplier.notes || ''
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [isOpen, editingSupplier]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      onError?.(t('Supplier name is required'));
      return;
    }

    const isEdit = Boolean(editingSupplier);
    if (isEdit && isOptimisticRecord(editingSupplier)) {
      onError?.(t('Could not save supplier'));
      return;
    }

    const authToken = token || localStorage.getItem('ezo_token');
    const targetId = isEdit ? getEntityId(editingSupplier) : '';
    const url = isEdit ? `/api/suppliers/${targetId}` : '/api/suppliers';
    const method = isEdit ? 'PUT' : 'POST';
    const payload = {
      ...form,
      creditLimit: Number(form.creditLimit) || 0,
      openingBalance: form.openingBalance === '' ? 0 : Number(form.openingBalance) || 0
    };
    const tempSupplier = isEdit
      ? {
          ...editingSupplier,
          ...payload,
          id: targetId,
          _id: editingSupplier._id || targetId,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('sup'),
          balance: payload.openingBalance,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setIsSaving(false);
    onSaved?.(tempSupplier, isEdit);
    onClose();

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'suppliers',
              targetId,
              patch: tempSupplier,
              resolveServerItem: (d) => d?.supplier
            }
          : {
              type: 'create',
              domain: 'suppliers',
              tempItem: tempSupplier,
              resolveServerItem: (d) => d?.supplier
            }
      ],
      request: async () => {
        const res = await apiClient.request({
          url,
          method,
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          data: payload,
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'suppliers',
      errorMessage: t('Could not save supplier'),
      silentGlobalError: Boolean(onError),
      onRollback: (msg) => {
        onError?.(msg || t('Could not save supplier'));
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-2xl w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <LuBuilding2 className="w-[18px] h-[18px] theme-text" />
            <h3 className="text-sm font-bold text-gray-900">
              {editingSupplier ? t('Edit Supplier • {{name}}', { name: editingSupplier.name }) : t('Add New Supplier')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Basic Details */}
          <div className="space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              {t('Basic & Contact Information')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Supplier Name *')}</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={t('e.g. Patel Agro Distributors')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Company / Trade Name')}</label>
                <input
                  type="text"
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder={t('Legal business name')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Contact Person')}</label>
                <input
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                  placeholder={t('Account / Sales manager')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Primary Phone')}</label>
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="9876543210"
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Alternate Phone')}</label>
                <input
                  type="tel"
                  value={form.altPhone}
                  onChange={(e) => setForm({ ...form, altPhone: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Email')}</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder={t('accounts@supplier.com')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>
          </div>

          {/* Tax & Address */}
          <div className="space-y-3 pt-2 border-t border-gray-100">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              {t('Tax & Address')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('GSTIN')}</label>
                <input
                  type="text"
                  value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                  placeholder={t('24AAAAA0000A1Z5')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('PAN Number')}</label>
                <input
                  type="text"
                  value={form.pan}
                  onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
                  placeholder={t('AAAAA0000A')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono uppercase"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-gray-700 mb-1">{t('Street Address')}</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder={t('Shop / Godown / Market address')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:col-span-2">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('City')}</label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('State')}</label>
                  <input
                    type="text"
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Pincode')}</label>
                  <input
                    type="text"
                    value={form.pincode}
                    onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Credit Terms & Bank Details */}
          <div className="space-y-3 pt-2 border-t border-gray-100">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              {t('Credit Terms, Opening Payable & Bank / UPI Details')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Payment Terms')}</label>
                <select
                  value={form.paymentTerms}
                  onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                >
                  {PAYMENT_TERM_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>{t(opt)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Credit Limit (₹)')}</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.creditLimit}
                  onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
                  placeholder={t('0 (No cap)')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Opening Payable (₹)')}</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.openingBalance}
                  onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                  placeholder="0"
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Bank Name')}</label>
                <input
                  type="text"
                  value={form.bankName}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Account Number')}</label>
                <input
                  type="text"
                  value={form.accountNumber}
                  onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('IFSC Code')}</label>
                <input
                  type="text"
                  value={form.ifscCode}
                  onChange={(e) => setForm({ ...form, ifscCode: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Supplier UPI ID')}</label>
                <input
                  type="text"
                  value={form.upiId}
                  onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                  placeholder={t('supplier@okicici')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Status')}</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                >
                  <option value="ACTIVE">{t('Active')}</option>
                  <option value="INACTIVE">{t('Inactive')}</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-gray-700 mb-1">{t('Notes')}</label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder={t('Delivery schedule, discount agreements, etc.')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
          >
            {t('Cancel')}
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isSaving && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
            <span>{editingSupplier ? t('Update Supplier') : t('Save Supplier')}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

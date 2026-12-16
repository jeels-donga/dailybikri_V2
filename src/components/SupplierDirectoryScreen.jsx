import React, { useState, useMemo, useEffect } from 'react';
import {
  LuBuilding2,
  LuPlus,
  LuSearch,
  LuPenLine,
  LuTrash2,
  LuPhone,
  LuMail,
  LuBookOpen,
  LuClock,
  LuWallet,
  LuShoppingBag,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuDownload
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import { SUPPLIER_PAYMENT_TERMS } from '../../shared/supplierAutomation';
import MultiSelectFilter from './common/MultiSelectFilter';
import { usePageHeader } from '../utils/pageHeader';
import SupplierFormModal from './SupplierFormModal';
import { useTranslation } from '../context/LanguageContext';
import { apiClient, getApiData } from '../utils/apiClient';

export default function SupplierDirectoryScreen({
  suppliers = [],
  purchases = [],
  token,
  onRefresh,
  onOpenLedger,
  onOpenOutstanding,
  onOpenPayments,
  onOpenPurchases
}) {
  const { t } = useTranslation();
  usePageHeader('Supplier Directory (Add / Edit Supplier)', 'Manage vendor profiles, GSTIN/PAN, credit limits, bank/UPI details & quick account navigation');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterModes, setFilterModes] = useState([]); // [] = ALL | ['ACTIVE', 'INACTIVE', 'DUE', 'GST', 'OVER_LIMIT']
  const [paymentTermsFilters, setPaymentTermsFilters] = useState([]);
  const [locationFilters, setLocationFilters] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [deletingSupplier, setDeletingSupplier] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, filterModes, paymentTermsFilters, locationFilters]);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const supplierSpendMap = useMemo(() => {
    const map = new Map();
    (purchases || []).forEach((p) => {
      if (p.status === 'DRAFT') return;
      const sid = String(p.supplier?.id || '');
      if (!sid || sid === 'walk-in') return;
      const prev = map.get(sid) || { bills: 0, spend: 0 };
      map.set(sid, {
        bills: prev.bills + 1,
        spend: prev.spend + (Number(p.grandTotal) || 0)
      });
    });
    return map;
  }, [purchases]);

  const metrics = useMemo(() => {
    const activeCount = suppliers.filter((s) => s.status !== 'INACTIVE').length;
    const gstCount = suppliers.filter((s) => String(s.gstin || '').trim().length >= 15).length;
    const totalPayable = suppliers.reduce((sum, s) => sum + Math.max(0, Number(s.balance) || 0), 0);
    const overLimitCount = suppliers.filter(
      (s) => Number(s.creditLimit) > 0 && Number(s.balance) > Number(s.creditLimit)
    ).length;
    return { total: suppliers.length, activeCount, gstCount, totalPayable, overLimitCount };
  }, [suppliers]);

  const paymentTermsOptions = useMemo(() => {
    const terms = new Set(SUPPLIER_PAYMENT_TERMS);
    suppliers.forEach((s) => {
      if (s.paymentTerms) terms.add(s.paymentTerms);
    });
    return Array.from(terms).map((tm) => ({ value: tm, label: t(tm) }));
  }, [suppliers, t]);

  const locationOptions = useMemo(() => {
    const locs = new Set();
    suppliers.forEach((s) => {
      const loc = (s.city || s.state || '').trim();
      if (loc) locs.add(loc);
    });
    return Array.from(locs).sort().map((loc) => ({ value: loc, label: loc }));
  }, [suppliers]);

  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return suppliers.filter((s) => {
      if (filterModes.length > 0) {
        const matchesMode = filterModes.some((fm) => {
          if (fm === 'ACTIVE') return s.status !== 'INACTIVE';
          if (fm === 'INACTIVE') return s.status === 'INACTIVE';
          if (fm === 'DUE') return (Number(s.balance) || 0) > 0.01;
          if (fm === 'GST') return String(s.gstin || '').trim().length >= 15;
          if (fm === 'OVER_LIMIT') return Number(s.creditLimit) > 0 && Number(s.balance) > Number(s.creditLimit);
          return false;
        });
        if (!matchesMode) return false;
      }
      if (paymentTermsFilters.length > 0 && !matchesMultiFilter(paymentTermsFilters, s.paymentTerms || 'Due on Receipt')) {
        return false;
      }
      if (locationFilters.length > 0 && !matchesMultiFilter(locationFilters, (s.city || s.state || '').trim())) {
        return false;
      }
      if (!q) return true;
      return (
        (s.name || '').toLowerCase().includes(q) ||
        (s.companyName || '').toLowerCase().includes(q) ||
        (s.contactPerson || '').toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        (s.gstin || '').toLowerCase().includes(q) ||
        (s.city || '').toLowerCase().includes(q)
      );
    });
  }, [suppliers, searchTerm, filterModes, paymentTermsFilters, locationFilters]);

  const { slice: pagedSuppliers, safePage } = paginate(filtered, page, pageSize);

  const handleDeleteSupplier = async () => {
    if (!deletingSupplier) return;
    setIsDeleting(true);
    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.delete(`/api/suppliers/${deletingSupplier.id || deletingSupplier._id}`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Supplier "{{name}}" deleted', { name: deletingSupplier.name }));
        setDeletingSupplier(null);
        if (onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Could not delete supplier'));
      }
    } catch {
      showToast('error', t('Network error deleting supplier'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Supplier Name',
      'Company',
      'Contact Person',
      'Phone',
      'Email',
      'GSTIN',
      'City',
      'Payment Terms',
      'Credit Limit',
      'Payable Balance',
      'Status'
    ];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((s) =>
      [
        s.name,
        s.companyName,
        s.contactPerson,
        s.phone,
        s.email,
        s.gstin,
        s.city,
        s.paymentTerms || 'Due on Receipt',
        Number(s.creditLimit || 0).toFixed(2),
        Number(s.balance || 0).toFixed(2),
        s.status || 'ACTIVE'
      ]
        .map(esc)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Suppliers_Directory_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-8">
      {toast && (
        <div className={`fixed top-16 right-4 z-50 px-4 py-3 rounded-xl shadow-lg border flex items-center gap-2 text-xs font-semibold ${
          toast.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          {toast.type === 'error' ? <LuTriangleAlert className="w-[18px] h-[18px]" /> : <LuCircleCheckBig className="w-[18px] h-[18px]" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Action Bar */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3 shadow-2xs">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 theme-hover-item text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" />
            <span>{t('Export CSV')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingSupplier(null);
              setIsModalOpen(true);
            }}
            className="px-4 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <LuPlus className="w-[18px] h-[18px]" />
            <span>{t('Add Supplier')}</span>
          </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Total Suppliers')}</p>
          <p className="text-xl font-bold font-mono text-gray-950 mt-1">{metrics.total}</p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('{{count}} active', { count: metrics.activeCount })}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('GSTIN Registered')}</p>
          <p className="text-xl font-bold font-mono text-blue-700 mt-1">{metrics.gstCount}</p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('Eligible for B2B ITC')}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Total Payable')}</p>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1">
            ₹{metrics.totalPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('Across registered suppliers')}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Over Credit Limit')}</p>
          <p className="text-xl font-bold font-mono text-amber-700 mt-1">{metrics.overLimitCount}</p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('Suppliers exceeding limit')}</p>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs space-y-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[240px]">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('Search supplier name, company, contact, phone, GSTIN, city...')}
              className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterModes([])}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                filterModes.length === 0
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
              }`}
            >
              {t('All')}
            </button>
            {[
              { id: 'ACTIVE', label: 'Active' },
              { id: 'DUE', label: 'With Payable' },
              { id: 'GST', label: 'GSTIN' },
              { id: 'OVER_LIMIT', label: 'Over Limit' },
              { id: 'INACTIVE', label: 'Inactive' }
            ].map((f) => {
              const active = filterModes.includes(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterModes((prev) => toggleMultiFilterValue(prev, f.id))}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    active
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
                  }`}
                >
                  {t(f.label)}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
          <MultiSelectFilter
            label={t('Payment Terms')}
            allLabel={t('All Terms')}
            selected={paymentTermsFilters}
            onChange={setPaymentTermsFilters}
            options={paymentTermsOptions}
          />
          {locationOptions.length > 0 && (
            <MultiSelectFilter
              label={t('City / State')}
              allLabel={t('All Locations')}
              searchable
              selected={locationFilters}
              onChange={setLocationFilters}
              options={locationOptions}
            />
          )}
          {(searchTerm || filterModes.length > 0 || paymentTermsFilters.length > 0 || locationFilters.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setFilterModes([]);
                setPaymentTermsFilters([]);
                setLocationFilters([]);
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>

        {pagedSuppliers.length === 0 ? (
          <div className="py-12 text-center text-gray-400 space-y-2 border-t border-gray-100">
            <LuBuilding2 className="w-8 h-8 mx-auto opacity-50" />
            <p className="text-xs font-semibold text-gray-600">{t('No suppliers match your filters')}</p>
            <p className="text-[11px]">{t('Click "Add Supplier" to create your first vendor profile.')}</p>
          </div>
        ) : (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedSuppliers.map((sup) => {
                const sid = sup.id || sup._id;
                const spendInfo = supplierSpendMap.get(String(sid)) || { bills: 0, spend: 0 };
                const bal = Number(sup.balance) || 0;
                const limit = Number(sup.creditLimit) || 0;
                const overLimit = limit > 0 && bal > limit;
                return (
                  <div key={sid} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-gray-900">{sup.name}</p>
                          {sup.status === 'INACTIVE' && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-gray-100 text-gray-500 border border-gray-200">
                              {t('INACTIVE')}
                            </span>
                          )}
                        </div>
                        {(sup.companyName || sup.city) && (
                          <p className="text-[10px] text-gray-500">
                            {[sup.companyName, sup.city, sup.state].filter(Boolean).join(' • ')}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-gray-600 mt-1">
                          {sup.contactPerson && <span className="font-semibold text-gray-700">{sup.contactPerson}</span>}
                          {sup.phone && (
                            <span className="font-mono inline-flex items-center gap-1">
                              <LuPhone className="w-[18px] h-[18px]" /> {sup.phone}
                            </span>
                          )}
                        </div>
                        {sup.email && (
                          <p className="text-[10px] text-gray-400 flex items-center gap-1 truncate">
                            <LuMail className="w-[18px] h-[18px] shrink-0" /> {sup.email}
                          </p>
                        )}
                        <p className="text-[10px] font-mono text-gray-500 mt-0.5">
                          {sup.gstin ? `${t('GST')}: ${sup.gstin}` : t('Unregistered')} • {t(sup.paymentTerms || 'Due on Receipt')}
                          {limit > 0 ? ` • ${t('Cap')} ₹${limit.toLocaleString('en-IN')}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`font-mono font-bold ${
                          bal > 0 ? 'text-rose-600' : bal < 0 ? 'text-emerald-700' : 'text-gray-500'
                        }`}>
                          ₹{Math.abs(bal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </p>
                        <p className="text-[10px] text-gray-400">
                          {bal > 0 ? (overLimit ? t('Over Limit!') : t('Payable')) : bal < 0 ? t('Advance') : t('Settled')}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100 flex-wrap">
                      <span className="font-mono text-[11px] text-gray-600">
                        {t('Spend')}: <b>₹{spendInfo.spend.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b> ({t('{{count}} bills', { count: spendInfo.bills })})
                      </span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {onOpenLedger && (
                          <button
                            type="button"
                            onClick={() => onOpenLedger(sup)}
                            title={t('Supplier Ledger')}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 cursor-pointer"
                          >
                            <LuBookOpen className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {onOpenOutstanding && (
                          <button
                            type="button"
                            onClick={() => onOpenOutstanding(sup)}
                            title={t('Supplier Outstanding')}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-amber-700 cursor-pointer"
                          >
                            <LuClock className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {onOpenPayments && (
                          <button
                            type="button"
                            onClick={() => onOpenPayments(sup)}
                            title={t('Supplier Payment History')}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-emerald-700 cursor-pointer"
                          >
                            <LuWallet className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {onOpenPurchases && (
                          <button
                            type="button"
                            onClick={() => onOpenPurchases(sup)}
                            title={t('Supplier Purchase History')}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-blue-700 cursor-pointer"
                          >
                            <LuShoppingBag className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSupplier(sup);
                            setIsModalOpen(true);
                          }}
                          title={t('Edit Supplier')}
                          className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 cursor-pointer"
                        >
                          <LuPenLine className="w-[18px] h-[18px]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingSupplier(sup)}
                          title={t('Delete Supplier')}
                          className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 cursor-pointer"
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                  <tr>
                    <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                    <th className="px-3.5 py-2.5">{t('Contact')}</th>
                    <th className="px-3.5 py-2.5">{t('Tax / Terms')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Purchases')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Payable Balance')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedSuppliers.map((sup) => {
                    const sid = sup.id || sup._id;
                    const spendInfo = supplierSpendMap.get(String(sid)) || { bills: 0, spend: 0 };
                    const bal = Number(sup.balance) || 0;
                    const limit = Number(sup.creditLimit) || 0;
                    const overLimit = limit > 0 && bal > limit;

                    return (
                      <tr key={sid} className="hover:bg-gray-50/70">
                        <td className="px-3.5 py-3">
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-gray-900">{sup.name}</p>
                            {sup.status === 'INACTIVE' && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-gray-100 text-gray-500 border border-gray-200">
                                {t('INACTIVE')}
                              </span>
                            )}
                          </div>
                          {(sup.companyName || sup.city) && (
                            <p className="text-[10px] text-gray-500">
                              {[sup.companyName, sup.city, sup.state].filter(Boolean).join(' • ')}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 text-[11px]">
                          {sup.contactPerson && <p className="font-semibold text-gray-700">{sup.contactPerson}</p>}
                          {sup.phone && (
                            <p className="font-mono text-gray-600 flex items-center gap-1">
                              <LuPhone className="w-[18px] h-[18px]" /> {sup.phone}
                            </p>
                          )}
                          {sup.email && (
                            <p className="text-gray-400 flex items-center gap-1 truncate max-w-[180px]">
                              <LuMail className="w-[18px] h-[18px] shrink-0" /> {sup.email}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 font-mono text-[11px]">
                          <p className="text-gray-800">{sup.gstin ? `${t('GST')}: ${sup.gstin}` : t('Unregistered')}</p>
                          <p className="text-[10px] text-gray-400 font-sans">
                            {t(sup.paymentTerms || 'Due on Receipt')}
                            {limit > 0 ? ` • ${t('Cap')} ₹${limit.toLocaleString('en-IN')}` : ''}
                          </p>
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono text-[11px]">
                          <p className="font-semibold text-gray-900">
                            ₹{spendInfo.spend.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </p>
                          <p className="text-[10px] text-gray-400">{t('{{count}} bill(s)', { count: spendInfo.bills })}</p>
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono">
                          <p className={`font-bold ${
                            bal > 0 ? 'text-rose-600' : bal < 0 ? 'text-emerald-700' : 'text-gray-500'
                          }`}>
                            ₹{Math.abs(bal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </p>
                          <p className="text-[10px] text-gray-400">
                            {bal > 0 ? (overLimit ? t('Over Limit!') : t('Payable')) : bal < 0 ? t('Advance') : t('Settled')}
                          </p>
                        </td>
                        <td className="px-3.5 py-3">
                          <div className="flex items-center justify-end gap-1">
                            {onOpenLedger && (
                              <button
                                type="button"
                                onClick={() => onOpenLedger(sup)}
                                title={t('Supplier Ledger')}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 theme-hover-item cursor-pointer"
                              >
                                <LuBookOpen className="w-[18px] h-[18px]" />
                              </button>
                            )}
                            {onOpenOutstanding && (
                              <button
                                type="button"
                                onClick={() => onOpenOutstanding(sup)}
                                title={t('Supplier Outstanding')}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-amber-700 hover:bg-amber-50 cursor-pointer"
                              >
                                <LuClock className="w-[18px] h-[18px]" />
                              </button>
                            )}
                            {onOpenPayments && (
                              <button
                                type="button"
                                onClick={() => onOpenPayments(sup)}
                                title={t('Supplier Payment History')}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                              >
                                <LuWallet className="w-[18px] h-[18px]" />
                              </button>
                            )}
                            {onOpenPurchases && (
                              <button
                                type="button"
                                onClick={() => onOpenPurchases(sup)}
                                title={t('Supplier Purchase History')}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-blue-700 hover:bg-blue-50 cursor-pointer"
                              >
                                <LuShoppingBag className="w-[18px] h-[18px]" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSupplier(sup);
                                setIsModalOpen(true);
                              }}
                              title={t('Edit Supplier')}
                              className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 theme-hover-item cursor-pointer"
                            >
                              <LuPenLine className="w-[18px] h-[18px]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingSupplier(sup)}
                              title={t('Delete Supplier')}
                              className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safePage}
              totalItems={filtered.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              label={t('suppliers')}
            />
          </div>
        )}
      </div>

      <SupplierFormModal
        isOpen={isModalOpen}
        editingSupplier={editingSupplier}
        token={token}
        onClose={() => {
          setIsModalOpen(false);
          setEditingSupplier(null);
        }}
        onSaved={(_sup, isEdit) => {
          showToast('success', isEdit ? t('Supplier updated successfully') : t('Supplier added successfully'));
        }}
        onError={(msg) => showToast('error', msg)}
      />

      {deletingSupplier && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Supplier "{{name}}"?', { name: deletingSupplier.name })}</h3>
            <p className="text-xs text-gray-600">
              {t('All ledger entries for this supplier will be removed. Historical purchase bills remain preserved.')}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSupplier(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteSupplier}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? t('Deleting...') : t('Delete Supplier')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

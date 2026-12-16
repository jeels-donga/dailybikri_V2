import React, { useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuCheck,
  LuCircleAlert,
  LuLoaderCircle,
  LuSearch,
  LuSmartphone,
  LuX
} from 'react-icons/lu';
import {
  formatWarrantyLabel,
  normalizeIdentifier,
  normalizeTrackingType
} from '../../shared/unitTracking';
import { useTranslation } from '../context/LanguageContext';
import { SkeletonUnitList } from './common/Skeleton';
import { VirtualizedList } from './common/VirtualizedList';

export default function SaleUnitPickerModal({
  isOpen,
  productId,
  productName,
  variantId = '',
  variantTitle = '',
  trackingType = 'serial',
  requiredQty = 1,
  initialSelectedIds = [],
  initialUnitSnapshots = [],
  allowQtySync = true,
  token,
  onConfirm,
  onClose
}) {
  const { t } = useTranslation();
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');
  const [conditionFilter, setConditionFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);

  const normType = normalizeTrackingType(trackingType);
  const isImei = normType === 'imei';
  const targetQty = Math.max(1, Math.floor(Number(requiredQty) || 1));

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds(Array.isArray(initialSelectedIds) ? initialSelectedIds.map((id) => String(id)) : []);
    setSearch('');
    setConditionFilter('all');
    setErrorMsg('');
  }, [isOpen, productId, variantId]);

  useEffect(() => {
    if (!isOpen || !productId) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const authToken = token || localStorage.getItem('ezo_token');
        const params = new URLSearchParams({
          productId: String(productId),
          status: 'in_stock'
        });
        if (variantId) params.set('variantId', String(variantId));
        const { ok, data } = await fetchAllPages(`/api/inventory-units?${params.toString()}`, 'units', {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        });
        if (!cancelled) {
          if (ok && data.success) {
            const fetched = Array.isArray(data.units) ? data.units : [];
            const existingIds = new Set(fetched.map((u) => String(u.id || u._id || '')));
            const extras = (Array.isArray(initialUnitSnapshots) ? initialUnitSnapshots : [])
              .filter((snap) => snap?.unitId && !existingIds.has(String(snap.unitId)))
              .map((snap) => ({
                id: String(snap.unitId),
                _id: String(snap.unitId),
                serialNumber: snap.serialNumber || '',
                imei2: snap.imei2 || '',
                srNo: snap.srNo || '',
                condition: snap.condition || 'new',
                grade: snap.grade || '',
                warrantyMonths: Number(snap.warrantyMonths) || 0,
                totalCost: Number(snap.costPrice) || 0,
                purchaseCost: Number(snap.costPrice) || 0,
                repairCostTotal: 0,
                notes: ''
              }));
            setUnits([...extras, ...fetched]);
          } else {
            setErrorMsg(data.message || t('Failed to load IMEI/Serial units.'));
          }
        }
      } catch {
        if (!cancelled) setErrorMsg(t('Network error loading units.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, productId, variantId, token]);

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units.filter((u) => {
      if (conditionFilter !== 'all' && u.condition !== conditionFilter) return false;
      if (!q) return true;
      return (
        String(u.serialNumber || '').toLowerCase().includes(q) ||
        String(u.imei2 || '').toLowerCase().includes(q) ||
        String(u.srNo || '').toLowerCase().includes(q) ||
        String(u.grade || '').toLowerCase().includes(q) ||
        String(u.notes || '').toLowerCase().includes(q)
      );
    });
  }, [units, search, conditionFilter]);

  const toggleId = (rawId) => {
    const uid = String(rawId || '');
    if (!uid) return;
    setSelectedIds((prev) => (
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    ));
  };

  const handleScanEnter = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const cleaned = normalizeIdentifier(search, normType).toLowerCase();
    if (!cleaned) return;
    const exact = units.find(
      (u) =>
        String(u.serialNumber || '').toLowerCase() === cleaned ||
        String(u.imei2 || '').toLowerCase() === cleaned ||
        String(u.srNo || '').toLowerCase() === cleaned
    );
    if (exact) {
      const uid = String(exact.id || exact._id || '');
      if (uid && !selectedIds.includes(uid)) {
        setSelectedIds((prev) => [...prev, uid]);
      }
      setSearch('');
      setErrorMsg('');
    } else {
      setErrorMsg(t('No in-stock unit matched "{{code}}".', { code: search.trim() }));
    }
  };

  const selectedUnits = useMemo(() => {
    const map = new Map(units.map((u) => [String(u.id || u._id || ''), u]));
    return selectedIds.map((id) => map.get(String(id))).filter(Boolean);
  }, [units, selectedIds]);

  const avgCostPrice = useMemo(() => {
    if (selectedUnits.length === 0) return 0;
    const total = selectedUnits.reduce((sum, u) => sum + Math.max(0, Number(u.totalCost || u.purchaseCost || 0)), 0);
    return Math.round((total / selectedUnits.length) * 100) / 100;
  }, [selectedUnits]);

  if (!isOpen) return null;

  const canConfirm = selectedUnits.length > 0 && (allowQtySync || selectedUnits.length === targetQty);

  const handleConfirm = () => {
    if (selectedUnits.length === 0) {
      setErrorMsg(isImei ? t('Select at least one IMEI to continue.') : t('Select at least one Serial number to continue.'));
      return;
    }
    if (!allowQtySync && selectedUnits.length !== targetQty) {
      setErrorMsg(t('Please select exactly {{qty}} unit(s).', { qty: targetQty }));
      return;
    }
    const snapshots = selectedUnits.map((u) => ({
      unitId: String(u.id || u._id),
      serialNumber: u.serialNumber,
      imei2: u.imei2 || '',
      srNo: u.srNo || '',
      condition: u.condition || 'new',
      grade: u.grade || '',
      warrantyMonths: Number(u.warrantyMonths) || 0,
      costPrice: Number(u.totalCost || u.purchaseCost || 0)
    }));
    onConfirm?.({
      unitIds: snapshots.map((s) => s.unitId),
      unitSnapshots: snapshots,
      avgCostPrice,
      selectedCount: snapshots.length
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-gray-100 bg-gray-50/70">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <LuSmartphone className="w-[18px] h-[18px] text-gray-800 shrink-0" />
              <h3 className="text-sm font-bold text-gray-900 truncate">
                {isImei
                  ? t('Select IMEI Units for Sale')
                  : (normType === 'dual_serial' ? t('Select AC Units for Sale') : t('Select Serial Units for Sale'))}
              </h3>
            </div>
            <p className="text-xs text-gray-500 truncate mt-0.5">
              {productName}{variantTitle ? ` • ${variantTitle}` : ''} ({t('Needed Qty')}: {targetQty})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-800 rounded-lg cursor-pointer"
          >
            <LuX className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 border-b border-gray-100 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <LuSearch className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleScanEnter}
                placeholder={
                  isImei
                    ? t('Scan or search IMEI 1 / IMEI 2 / SR No., press Enter...')
                    : (normType === 'dual_serial'
                        ? t('Scan or search Srno-Indoor / Srno-Outdoor, press Enter...')
                        : t('Scan or search Serial number, press Enter...'))
                }
                className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-gray-900/15"
              />
            </div>
            {isImei && (
              <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl text-[11px] font-medium">
                {['all', 'new', 'used'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setConditionFilter(c)}
                    className={`px-2.5 py-1 rounded-lg capitalize cursor-pointer ${
                      conditionFilter === c ? 'bg-white text-gray-900 shadow-2xs font-semibold' : 'text-gray-600'
                    }`}
                  >
                    {c === 'all' ? t('All') : (c === 'new' ? t('New') : t('Used'))}
                  </button>
                ))}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              <LuCircleAlert className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-between text-[11px] text-gray-600">
            <span>
              {t('Selected')}: <strong className="font-mono text-gray-900">{selectedUnits.length}</strong> / {targetQty} {t('needed')}
              {allowQtySync && selectedUnits.length !== targetQty && selectedUnits.length > 0 && (
                <span className="ml-1.5 text-amber-700">({t('Qty will sync on confirm')})</span>
              )}
            </span>
            {selectedUnits.length > 0 && (
              <span className="font-mono text-gray-700">
                {t('Avg Cost')}: <strong>₹{avgCostPrice.toLocaleString('en-IN')}</strong>
              </span>
            )}
          </div>
        </div>

        <div className="flex-1 p-3.5">
          {loading ? (
            <SkeletonUnitList count={5} />
          ) : filteredUnits.length === 0 ? (
            <div className="py-12 text-center text-xs text-gray-400">
              {t('No in-stock units found for this item.')}
            </div>
          ) : (
            <VirtualizedList
              items={filteredUnits}
              estimateSize={88}
              getItemKey={(u) => String(u.id || u._id || '')}
              ariaLabel={t('In-Stock Units')}
              maxHeight="55vh"
              renderItem={(u) => {
                const uid = String(u.id || u._id || '');
                const checked = selectedIds.includes(uid);
                const warLabel = formatWarrantyLabel(u.warrantyMonths);
                const costTotal = Number(u.totalCost || u.purchaseCost || 0);
                const repairTotal = Number(u.repairCostTotal) || 0;
                return (
                  <button
                    type="button"
                    onClick={() => toggleId(uid)}
                    className={`w-full mb-2 flex items-start justify-between gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    checked
                      ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
                      : 'bg-white text-gray-800 border-gray-200 hover:border-gray-400'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold tracking-tight">
                        {normType === 'dual_serial' ? `${t('Srno-Indoor')}: ${u.serialNumber}` : u.serialNumber}
                        {u.imei2 ? (normType === 'dual_serial' ? ` / ${t('Srno-Outdoor')}: ${u.imei2}` : ` / ${u.imei2}`) : ''}
                        {u.srNo ? ` • ${t('SR No.')}: ${u.srNo}` : ''}
                      </span>
                      {u.condition === 'used' ? (
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${checked ? 'bg-amber-400/20 text-amber-200' : 'bg-amber-100 text-amber-800'}`}>
                          {t('Used')}{u.grade ? ` • ${u.grade}` : ''}
                        </span>
                      ) : (
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${checked ? 'bg-emerald-400/20 text-emerald-200' : 'bg-emerald-50 text-emerald-700'}`}>
                          {t('New')}
                        </span>
                      )}
                      {u.batteryHealth !== null && u.batteryHealth !== undefined && (
                        <span className={`text-[10px] font-mono ${checked ? 'text-gray-300' : 'text-gray-500'}`}>
                          {u.batteryHealth}% {t('Battery')}
                        </span>
                      )}
                      {warLabel && (
                        <span className={`text-[10px] ${checked ? 'text-gray-300' : 'text-gray-500'}`}>
                          • {warLabel}
                        </span>
                      )}
                    </div>
                    <div className={`text-[11px] font-mono ${checked ? 'text-gray-300' : 'text-gray-500'}`}>
                      {t('Cost')}: ₹{costTotal.toLocaleString('en-IN')}
                      {repairTotal > 0 ? ` (${t('Incl. Repair')} ₹${repairTotal.toLocaleString('en-IN')})` : ''}
                      {u.notes ? ` • ${u.notes}` : ''}
                    </div>
                  </div>
                  <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                    checked ? 'bg-white text-gray-900 border-white' : 'border-gray-300 bg-gray-50'
                  }`}>
                    {checked && <LuCheck className="w-3.5 h-3.5" />}
                  </div>
                  </button>
                );
              }}
            />
          )}
        </div>

        <div className="px-4 py-3 border-t border-gray-100 bg-gray-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-200 rounded-xl hover:bg-gray-100 cursor-pointer"
          >
            {t('Cancel')}
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="px-4 py-2 text-xs font-semibold text-white bg-gray-900 rounded-xl hover:bg-gray-800 disabled:opacity-50 cursor-pointer"
          >
            {t('Confirm ({{count}} Selected)', { count: selectedUnits.length })}
          </button>
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuCheck,
  LuCircleAlert,
  LuCircleCheckBig,
  LuLoaderCircle,
  LuPenLine,
  LuPlus,
  LuSearch,
  LuSmartphone,
  LuTrash2,
  LuWrench,
  LuX
} from 'react-icons/lu';
import {
  ID_PROOF_TYPES,
  UNIT_COST_CATEGORIES,
  UNIT_GRADES,
  WARRANTY_PRESETS,
  formatWarrantyLabel,
  normalizeTrackingType,
  parseBulkIdentifierInput
} from '../../shared/unitTracking';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter
} from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { SkeletonUnitList } from './common/Skeleton';
import { VirtualizedList } from './common/VirtualizedList';
import { apiClient, getApiData } from '../utils/apiClient';

const STATUS_BADGE_MAP = {
  in_stock: { label: 'In Stock', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  sold: { label: 'Sold', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  returned_to_supplier: { label: 'Returned', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  in_repair: { label: 'In Repair', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  damaged: { label: 'Damaged', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
};

function formatDateShort(val) {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
}

export default function UnitManagementModal({
  isOpen,
  product,
  variant = null,
  token,
  onClose,
  onChanged
}) {
  const { t } = useTranslation();
  const { runOptimisticLocal } = useOptimistic();
  if (!isOpen || !product) return null;

  const productId = String(product.id || product._id || '');
  const variantId = variant ? String(variant.id || '') : '';
  const trackingType = normalizeTrackingType(product.trackingType);
  const normType = trackingType;
  const isImei = trackingType === 'imei';
  const defaultWarranty = Math.max(
    0,
    Number(variant?.warrantyMonths ?? product.defaultWarrantyMonths) || 0
  );
  const defaultCost = Number(
    variant?.costPrice || product.wholesalePrice || product.costPrice || 0
  );

  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilters, setStatusFilters] = useState([]);
  const [conditionFilters, setConditionFilters] = useState([]);
  const [gradeFilters, setGradeFilters] = useState([]);
  const [warrantyFilter, setWarrantyFilter] = useState('all'); // 'all' | 'with_warranty' | 'no_warranty'
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Add Opening Stock State
  const [showAddForm, setShowAddForm] = useState(false);
  const [addCondition, setAddCondition] = useState('new');
  const [bulkText, setBulkText] = useState('');
  const [singlePrimary, setSinglePrimary] = useState('');
  const [singleImei2, setSingleImei2] = useState('');
  const [singleSrNo, setSingleSrNo] = useState('');
  const [addCost, setAddCost] = useState(() => (defaultCost > 0 ? String(defaultCost) : ''));
  const [addWarranty, setAddWarranty] = useState(String(defaultWarranty));
  const [addBattery, setAddBattery] = useState('');
  const [addGrade, setAddGrade] = useState('A');
  const [addSellerName, setAddSellerName] = useState('');
  const [addSellerPhone, setAddSellerPhone] = useState('');
  const [addSellerIdType, setAddSellerIdType] = useState(ID_PROOF_TYPES[0]);
  const [addSellerIdNum, setAddSellerIdNum] = useState('');
  const [savingAdd, setSavingAdd] = useState(false);

  // Repair / Cost Drawer per unit
  const [costTargetUnitId, setCostTargetUnitId] = useState('');
  const [costForm, setCostForm] = useState({
    category: 'repair',
    title: '',
    amount: '',
    paymentMode: 'Cash',
    note: ''
  });
  const [savingCost, setSavingCost] = useState(false);

  // Inline Edit unit
  const [editingUnitId, setEditingUnitId] = useState('');
  const [editDraft, setEditDraft] = useState({
    serialNumber: '',
    imei2: '',
    srNo: '',
    batteryHealth: '',
    grade: '',
    warrantyMonths: '0',
    status: 'in_stock',
    notes: ''
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const getHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const notifySuccess = (msg) => {
    setErrorMsg('');
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  const fetchUnits = async ({ silent = false } = {}) => {
    if (!productId) return;
    if (!silent) setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({ productId });
      if (variantId) params.set('variantId', variantId);
      const { ok, data } = await fetchAllPages(`/api/inventory-units?${params.toString()}`, 'units', {
        headers: getHeaders(),
        silent
      });
      if (ok && data.success) {
        const fetched = Array.isArray(data.units) ? data.units : [];
        setUnits(fetched);
        return fetched;
      } else {
        setErrorMsg(data.message || t('Failed to load IMEI/Serial units.'));
      }
    } catch {
      setErrorMsg(t('Network error loading units.'));
    } finally {
      if (!silent) setLoading(false);
    }
    return null;
  };

  useEffect(() => {
    fetchUnits();
  }, [productId, variantId]);

  const parsedBulk = useMemo(
    () => parseBulkIdentifierInput(bulkText, trackingType),
    [bulkText, trackingType]
  );

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units.filter((u) => {
      if (!matchesMultiFilter(statusFilters, u.status)) return false;
      if (!matchesMultiFilter(conditionFilters, u.condition || 'new')) return false;
      if (gradeFilters.length > 0 && !matchesMultiFilter(gradeFilters, u.grade || '')) return false;
      if (warrantyFilter === 'with_warranty' && (Number(u.warrantyMonths) || 0) <= 0) return false;
      if (warrantyFilter === 'no_warranty' && (Number(u.warrantyMonths) || 0) > 0) return false;
      if (!isDateInFilterRange(u.purchasedAt || u.soldAt || u.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!q) return true;
      return (
        (u.serialNumber || '').toLowerCase().includes(q) ||
        (u.imei2 || '').toLowerCase().includes(q) ||
        (u.srNo || '').toLowerCase().includes(q) ||
        (u.seller?.name || '').toLowerCase().includes(q) ||
        (u.seller?.phone || '').toLowerCase().includes(q) ||
        (u.customerName || '').toLowerCase().includes(q) ||
        (u.purchaseNumber || '').toLowerCase().includes(q) ||
        (u.soldInvoiceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [units, search, statusFilters, conditionFilters, gradeFilters, warrantyFilter, dateRange, customStartDate, customEndDate]);

  const summary = useMemo(() => {
    const inStock = units.filter((u) => u.status === 'in_stock');
    const sold = units.filter((u) => u.status === 'sold');
    const valuation = inStock.reduce(
      (sum, u) => sum + (Number(u.totalCost ?? u.purchaseCost) || 0),
      0
    );
    const totalRepairs = units.reduce(
      (sum, u) => sum + (Number(u.repairCostTotal) || 0),
      0
    );
    return {
      inStockCount: inStock.length,
      soldCount: sold.length,
      valuation,
      totalRepairs
    };
  }, [units]);

  const handleAddUnits = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    let unitsPayload = [];
    if (addCondition === 'new') {
      if (parsedBulk.entries.length === 0) {
        setErrorMsg(t('Paste or enter at least one valid IMEI or Serial number.'));
        return;
      }
      if (parsedBulk.invalidEntries.length > 0) {
        setErrorMsg(parsedBulk.invalidEntries[0].error);
        return;
      }
      unitsPayload = parsedBulk.validEntries.map((entry) => ({
        serialNumber: entry.serialNumber,
        imei2: entry.imei2,
        srNo: entry.srNo || ''
      }));
    } else {
      if (!singlePrimary.trim()) {
        setErrorMsg(
          isImei
            ? t('IMEI 1 is required.')
            : (normType === 'dual_serial' ? t('Srno-Indoor is required.') : t('Serial number is required.'))
        );
        return;
      }
      if (isImei && !singleSrNo.trim()) {
        setErrorMsg(t('SR No. is required.'));
        return;
      }
      unitsPayload = [
        {
          serialNumber: singlePrimary.trim(),
          imei2: isImei || normType === 'dual_serial' ? singleImei2.trim() : '',
          srNo: isImei ? singleSrNo.trim() : '',
          batteryHealth: addBattery !== '' ? Number(addBattery) : null,
          grade: addGrade,
          sellerName: addSellerName.trim(),
          sellerPhone: addSellerPhone.trim(),
          sellerIdProofType: addSellerIdType,
          sellerIdProofNumber: addSellerIdNum.trim()
        }
      ];
    }

    const prevBulk = bulkText;
    const prevPrimary = singlePrimary;
    const prevImei2 = singleImei2;
    const prevSrNo = singleSrNo;
    const prevBattery = addBattery;
    const prevSellerName = addSellerName;
    const prevSellerPhone = addSellerPhone;
    const prevSellerIdNum = addSellerIdNum;
    const submittedCost = Number(addCost) || 0;
    const submittedWarranty = Number(addWarranty) || 0;
    const submittedCondition = addCondition;

    const tempUnits = unitsPayload.map((entry) => ({
      id: createOptimisticId('unit'),
      productId,
      variantId,
      serialNumber: entry.serialNumber,
      imei2: entry.imei2 || '',
      srNo: entry.srNo || '',
      condition: submittedCondition,
      status: 'in_stock',
      purchaseCost: submittedCost,
      repairCostTotal: 0,
      totalCost: submittedCost,
      warrantyMonths: submittedWarranty,
      batteryHealth: entry.batteryHealth ?? null,
      grade: entry.grade || '',
      seller: entry.sellerName
        ? {
            name: entry.sellerName,
            phone: entry.sellerPhone || '',
            idProofType: entry.sellerIdProofType || '',
            idProofNumber: entry.sellerIdProofNumber || ''
          }
        : undefined,
      costs: [],
      purchasedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      _optimistic: true
    }));

    setBulkText('');
    setSinglePrimary('');
    setSingleImei2('');
    setSingleSrNo('');
    setAddBattery('');
    setAddSellerName('');
    setAddSellerPhone('');
    setAddSellerIdNum('');
    setShowAddForm(false);
    setSavingAdd(false);
    notifySuccess(t('Added {{count}} unit(s) to stock.', { count: unitsPayload.length }));

    void runOptimisticLocal({
      currentList: units,
      setList: setUnits,
      actions: tempUnits.map((tempUnit, idx) => ({
        type: 'create',
        tempItem: tempUnit,
        resolveServerItem: (d) => (Array.isArray(d?.units) ? d.units[idx] : undefined)
      })),
      request: async () => {
        const res = await apiClient.post(
          '/api/inventory-units',
          {
            productId,
            variantId,
            condition: submittedCondition,
            purchaseCost: submittedCost,
            warrantyMonths: submittedWarranty,
            units: unitsPayload
          },
          { headers: getHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Unable to add units.'),
      onCommit: async () => {
        const latest = await fetchUnits({ silent: true });
        if (onChanged) await onChanged(latest);
      },
      onRollback: (msg) => {
        setSuccessMsg('');
        setBulkText(prevBulk);
        setSinglePrimary(prevPrimary);
        setSingleImei2(prevImei2);
        setSingleSrNo(prevSrNo);
        setAddBattery(prevBattery);
        setAddSellerName(prevSellerName);
        setAddSellerPhone(prevSellerPhone);
        setAddSellerIdNum(prevSellerIdNum);
        setShowAddForm(true);
        setErrorMsg(msg || t('Unable to add units.'));
      }
    });
  };

  const handleAddCost = async (e) => {
    e.preventDefault();
    if (!costTargetUnitId) return;
    if (!costForm.title.trim() || !(Number(costForm.amount) > 0)) {
      setErrorMsg(t('Enter repair title and positive amount.'));
      return;
    }
    const targetUnit = units.find((u) => getEntityId(u) === costTargetUnitId);
    if (!targetUnit || isOptimisticRecord(targetUnit)) {
      setErrorMsg(t('Failed to add repair cost.'));
      return;
    }

    const submittedUnitId = costTargetUnitId;
    const prevForm = { ...costForm };
    const addedAmount = Number(costForm.amount);
    const optimisticCost = {
      id: createOptimisticId('ucost'),
      category: costForm.category,
      title: costForm.title.trim(),
      amount: addedAmount,
      paymentMode: costForm.paymentMode,
      note: costForm.note.trim(),
      addedAt: new Date().toISOString()
    };
    const nextCosts = [...(Array.isArray(targetUnit.costs) ? targetUnit.costs : []), optimisticCost];
    const nextRepairTotal = (Number(targetUnit.repairCostTotal) || 0) + addedAmount;
    const nextTotalCost = (Number(targetUnit.purchaseCost) || 0) + nextRepairTotal;

    setErrorMsg('');
    setCostForm({ category: 'repair', title: '', amount: '', paymentMode: 'Cash', note: '' });
    setSavingCost(false);
    notifySuccess(t('Repair cost added & total unit cost updated.'));

    void runOptimisticLocal({
      currentList: units,
      setList: setUnits,
      actions: [
        {
          type: 'update',
          targetId: submittedUnitId,
          patch: {
            costs: nextCosts,
            repairCostTotal: nextRepairTotal,
            totalCost: nextTotalCost
          },
          resolveServerItem: (d) => d?.unit
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/inventory-units/${submittedUnitId}/costs`,
          {
            category: prevForm.category,
            title: prevForm.title.trim(),
            amount: addedAmount,
            paymentMode: prevForm.paymentMode,
            note: prevForm.note.trim()
          },
          { headers: getHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Failed to add repair cost.'),
      onCommit: async () => {
        const latest = await fetchUnits({ silent: true });
        if (onChanged) await onChanged(latest);
      },
      onRollback: (msg) => {
        setSuccessMsg('');
        setCostForm(prevForm);
        setErrorMsg(msg || t('Failed to add repair cost.'));
      }
    });
  };

  const handleDeleteCost = async (unitId, costId) => {
    try {
      const res = await apiClient.delete(`/api/inventory-units/${unitId}/costs/${costId}`, {
        headers: getHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success && data.unit) {
        const nextList = units.map((u) => ((u.id || u._id) === unitId ? data.unit : u));
        setUnits(nextList);
        notifySuccess(t('Cost entry removed.'));
        if (onChanged) await onChanged(nextList);
      } else {
        setErrorMsg(data.message || t('Failed to remove cost entry.'));
      }
    } catch {
      setErrorMsg(t('Network error removing cost entry.'));
    }
  };

  const startEditUnit = (u) => {
    setEditingUnitId(u.id || u._id);
    setEditDraft({
      serialNumber: u.serialNumber || '',
      imei2: u.imei2 || '',
      srNo: u.srNo || '',
      batteryHealth: u.batteryHealth !== null && u.batteryHealth !== undefined ? String(u.batteryHealth) : '',
      grade: u.grade || '',
      warrantyMonths: String(u.warrantyMonths || 0),
      status: u.status || 'in_stock',
      notes: u.notes || ''
    });
  };

  const handleSaveUnitEdit = async (unitId) => {
    const targetUnit = units.find((u) => getEntityId(u) === unitId);
    if (!targetUnit || isOptimisticRecord(targetUnit)) {
      setErrorMsg(t('Unable to update unit.'));
      return;
    }
    const prevDraft = { ...editDraft };
    const patch = {
      serialNumber: prevDraft.serialNumber.trim(),
      imei2: prevDraft.imei2.trim(),
      srNo: (prevDraft.srNo || '').trim(),
      batteryHealth: prevDraft.batteryHealth !== '' ? Number(prevDraft.batteryHealth) : null,
      grade: prevDraft.grade,
      warrantyMonths: Number(prevDraft.warrantyMonths) || 0,
      status: prevDraft.status,
      notes: prevDraft.notes.trim()
    };

    setErrorMsg('');
    setEditingUnitId('');
    setSavingEdit(false);
    notifySuccess(t('Unit updated.'));

    void runOptimisticLocal({
      currentList: units,
      setList: setUnits,
      actions: [
        {
          type: 'update',
          targetId: unitId,
          patch,
          resolveServerItem: (d) => d?.unit
        }
      ],
      request: async () => {
        const res = await apiClient.put(`/api/inventory-units/${unitId}`, patch, {
          headers: getHeaders(),
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Unable to update unit.'),
      onCommit: async () => {
        const latest = await fetchUnits({ silent: true });
        if (onChanged) await onChanged(latest);
      },
      onRollback: (msg) => {
        setSuccessMsg('');
        setEditingUnitId(unitId);
        setEditDraft(prevDraft);
        setErrorMsg(msg || t('Unable to update unit.'));
      }
    });
  };

  const handleDeleteUnit = async (u) => {
    const uid = u.id || u._id;
    if (!confirm(t('Delete unit "{{serial}}" from inventory?', { serial: u.serialNumber }))) return;
    try {
      const res = await apiClient.delete(`/api/inventory-units/${uid}`, {
        headers: getHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        const nextList = units.filter((item) => (item.id || item._id) !== uid);
        setUnits(nextList);
        notifySuccess(t('Unit removed.'));
        if (onChanged) await onChanged(nextList);
      } else {
        setErrorMsg(data.message || t('Unable to delete unit.'));
      }
    } catch {
      setErrorMsg(t('Network error deleting unit.'));
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full max-h-[94dvh] flex flex-col overflow-hidden border border-slate-200 my-auto">
        {/* Header */}
        <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <LuSmartphone className="w-[18px] h-[18px] text-purple-300 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold truncate">{product.name}</h3>
                {variant?.title && (
                  <span className="px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-200 border border-purple-400/30 text-[11px] font-semibold">
                    {variant.title}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-md bg-white/10 text-slate-200 text-[10px] font-mono uppercase">
                  {isImei
                    ? t('IMEI Tracked')
                    : (normType === 'dual_serial' ? t('AC Dual Serial') : t('Serial Tracked'))}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {t('Manage serial/IMEI units, condition, warranty, and repair costs')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer shrink-0"
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <p className="text-[10px] font-semibold text-emerald-700 uppercase">{t('In Stock')}</p>
              <p className="text-lg font-mono font-bold text-emerald-900">{summary.inStockCount}</p>
            </div>
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
              <p className="text-[10px] font-semibold text-blue-700 uppercase">{t('Sold')}</p>
              <p className="text-lg font-mono font-bold text-blue-900">{summary.soldCount}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[10px] font-semibold text-slate-600 uppercase">{t('Stock Valuation')}</p>
              <p className="text-lg font-mono font-bold text-slate-900">
                ₹{summary.valuation.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <p className="text-[10px] font-semibold text-amber-700 uppercase">{t('Total Repairs')}</p>
              <p className="text-lg font-mono font-bold text-amber-900">
                ₹{summary.totalRepairs.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2 font-medium">
              <LuCircleAlert className="w-[18px] h-[18px] shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center gap-2 font-medium">
              <LuCircleCheckBig className="w-[18px] h-[18px] shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Filter & Add Opening Stock Bar */}
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                <div className="relative flex-1 min-w-[180px]">
                  <LuSearch className="w-[18px] h-[18px] text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('Search IMEI, serial, seller, customer, or bill #...')}
                    className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-hidden"
                  />
                </div>
                <MultiSelectFilter
                  label={t('Status')}
                  allLabel={t('All Statuses')}
                  selected={statusFilters}
                  onChange={setStatusFilters}
                  options={[
                    { value: 'in_stock', label: t('In Stock') },
                    { value: 'sold', label: t('Sold') },
                    { value: 'returned_to_supplier', label: t('Returned') },
                    { value: 'in_repair', label: t('In Repair') },
                    { value: 'damaged', label: t('Damaged') }
                  ]}
                />
                <MultiSelectFilter
                  label={t('Condition')}
                  allLabel={t('All Conditions')}
                  selected={conditionFilters}
                  onChange={setConditionFilters}
                  options={[
                    { value: 'new', label: t('New') },
                    { value: 'used', label: t('Used') }
                  ]}
                />
              </div>

              <button
                type="button"
                onClick={() => setShowAddForm((prev) => !prev)}
                className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <LuPlus className="w-[18px] h-[18px]" />
                <span>{showAddForm ? t('Close Add Form') : t('Add Opening Stock')}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80">
              <MultiSelectFilter
                label={t('Grade')}
                allLabel={t('All Grades')}
                selected={gradeFilters}
                onChange={setGradeFilters}
                options={UNIT_GRADES.map((g) => ({ value: g, label: g }))}
              />
              <select
                value={warrantyFilter}
                onChange={(e) => setWarrantyFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium"
              >
                <option value="all">{t('All Warranty')}</option>
                <option value="with_warranty">{t('With Warranty')}</option>
                <option value="no_warranty">{t('No Warranty')}</option>
              </select>
              <DateRangeFilterBar
                range={dateRange}
                onRangeChange={setDateRange}
                customStartDate={customStartDate}
                customEndDate={customEndDate}
                onCustomStartChange={setCustomStartDate}
                onCustomEndChange={setCustomEndDate}
                presets={SHORT_DATE_RANGE_PRESETS}
              />
            </div>
          </div>

          {/* Add Opening Stock Form */}
          {showAddForm && (
            <form onSubmit={handleAddUnits} className="p-4 rounded-xl border border-purple-200 bg-purple-50/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800">
                  {t('Add Opening Stock Units')}
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setAddCondition('new')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      addCondition === 'new' ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    {t('New')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddCondition('used')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      addCondition === 'used' ? 'bg-amber-600 text-white' : 'text-slate-600'
                    }`}
                  >
                    {t('Used')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{t('Purchase Cost (₹)')}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={addCost}
                    onChange={(e) => setAddCost(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{t('Warranty')}</label>
                  <select
                    value={addWarranty}
                    onChange={(e) => setAddWarranty(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
                  >
                    {WARRANTY_PRESETS.map((w) => (
                      <option key={w.months} value={w.months}>{t(w.label)}</option>
                    ))}
                  </select>
                </div>
              </div>

              {addCondition === 'new' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-slate-700">
                      {isImei
                        ? t('Paste IMEI List (one per line; e.g. SRNo | IMEI 1 | IMEI 2)')
                        : (normType === 'dual_serial'
                            ? t('Paste AC Serials (one per line; Srno-Indoor | Srno-Outdoor)')
                            : t('Paste Serial Numbers (one per line or comma-separated)'))}
                    </label>
                    <span className="font-mono text-[11px] text-slate-600">
                      {t('Valid: {{valid}} / {{total}}', {
                        valid: parsedBulk.validEntries.length,
                        total: parsedBulk.entries.length
                      })}
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={
                      isImei
                        ? 'C02X9988 | 356938035643809 | 356938035643817\nC02X9989 | 352099001761481 | 352099001761499'
                        : (normType === 'dual_serial' ? 'IND-001 | OUT-001\nIND-002 | OUT-002' : 'SN001\nSN002')
                    }
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-xs"
                  />
                  {parsedBulk.invalidEntries.length > 0 && (
                    <p className="text-[11px] text-rose-600 font-medium">
                      {t('Line {{line}}: {{error}}', {
                        line: parsedBulk.invalidEntries[0].lineNumber,
                        error: parsedBulk.invalidEntries[0].error
                      })}
                    </p>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {isImei && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{t('SR No. *')}</label>
                      <input
                        type="text"
                        value={singleSrNo}
                        onChange={(e) => setSingleSrNo(e.target.value)}
                        placeholder="C02X1234ABCD"
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {isImei
                        ? t('IMEI 1 *')
                        : (normType === 'dual_serial' ? t('Srno-Indoor *') : t('Serial Number *'))}
                    </label>
                    <input
                      type="text"
                      value={singlePrimary}
                      onChange={(e) => setSinglePrimary(e.target.value)}
                      placeholder={isImei ? '356938035643809' : (normType === 'dual_serial' ? 'IND-001' : 'SN001')}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  {(isImei || normType === 'dual_serial') && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {isImei ? t('IMEI 2 (Optional)') : t('Srno-Outdoor (Optional)')}
                      </label>
                      <input
                        type="text"
                        value={singleImei2}
                        onChange={(e) => setSingleImei2(e.target.value)}
                        placeholder={isImei ? '356938035643817' : 'OUT-001'}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                      />
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{t('Battery %')}</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={addBattery}
                        onChange={(e) => setAddBattery(e.target.value)}
                        placeholder="88"
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{t('Grade')}</label>
                      <select
                        value={addGrade}
                        onChange={(e) => setAddGrade(e.target.value)}
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg"
                      >
                        {UNIT_GRADES.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{t('Seller Name')}</label>
                    <input
                      type="text"
                      value={addSellerName}
                      onChange={(e) => setAddSellerName(e.target.value)}
                      placeholder={t('Seller full name')}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{t('Seller Mobile')}</label>
                    <input
                      type="tel"
                      value={addSellerPhone}
                      onChange={(e) => setAddSellerPhone(e.target.value)}
                      placeholder="9876543210"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={addSellerIdType}
                      onChange={(e) => setAddSellerIdType(e.target.value)}
                      className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px]"
                    >
                      {ID_PROOF_TYPES.map((tp) => (
                        <option key={tp} value={tp}>{t(tp)}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={addSellerIdNum}
                      onChange={(e) => setAddSellerIdNum(e.target.value)}
                      placeholder={t('ID Ref / Last 4')}
                      className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingAdd}
                  className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingAdd && <LuLoaderCircle className="w-[16px] h-[16px] animate-spin" />}
                  <span>{t('Save Units')}</span>
                </button>
              </div>
            </form>
          )}

          {/* Units Table */}
          {loading ? (
            <SkeletonUnitList count={5} />
          ) : filteredUnits.length === 0 ? (
            <div className="py-10 text-center border-2 border-dashed border-slate-200 rounded-xl text-slate-400">
              {t('No matching IMEI/Serial units found. Add stock via Purchase Entry or "Add Opening Stock".')}
            </div>
          ) : (
            <div>
              <VirtualizedList
                items={filteredUnits}
                estimateSize={168}
                getItemKey={(u) => u.id || u._id}
                ariaLabel={t('Tracked Units')}
                maxHeight="62vh"
                renderItem={(u) => {
                  const uid = u.id || u._id;
                  const stMeta = STATUS_BADGE_MAP[u.status] || STATUS_BADGE_MAP.in_stock;
                  const isEditingRow = editingUnitId === uid;
                  const isCostOpen = costTargetUnitId === uid;
                  const warText = formatWarrantyLabel(u.warrantyMonths) || t('None');

                  return (
                    <div className="border border-slate-200 rounded-xl bg-white p-3.5 space-y-2.5 mb-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm text-slate-900">
                            {normType === 'dual_serial' ? `${t('Srno-Indoor')}: ${u.serialNumber}` : u.serialNumber}
                          </span>
                          {u.imei2 && (
                            <span className="font-mono text-[11px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                              {normType === 'dual_serial' ? t('Srno-Outdoor') : t('IMEI 2')}: {u.imei2}
                            </span>
                          )}
                          {u.srNo && (
                            <span className="font-mono text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                              {t('SR No.')}: {u.srNo}
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${stMeta.cls}`}>
                            {t(stMeta.label)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            u.condition === 'used'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}>
                            {u.condition === 'used' ? t('Used') : t('New')}
                            {u.condition === 'used' && u.grade ? ` • ${t('Grade')} ${u.grade}` : ''}
                            {u.condition === 'used' && u.batteryHealth !== null && u.batteryHealth !== undefined
                              ? ` • ${u.batteryHealth}%`
                              : ''}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                          <span>
                            {t('Purchase')}: <b className="font-mono text-slate-800">₹{(Number(u.purchaseCost) || 0).toLocaleString('en-IN')}</b>
                          </span>
                          <span>
                            {t('Repairs')}: <b className="font-mono text-amber-700">₹{(Number(u.repairCostTotal) || 0).toLocaleString('en-IN')}</b>
                          </span>
                          <span>
                            {t('Total Cost')}: <b className="font-mono text-slate-950">₹{(Number(u.totalCost ?? u.purchaseCost) || 0).toLocaleString('en-IN')}</b>
                          </span>
                          <span>
                            {t('Warranty')}: <b>{warText}</b>
                            {u.warrantyEndDate ? ` (${t('Till')} ${formatDateShort(u.warrantyEndDate)})` : ''}
                          </span>
                          {u.purchaseNumber && (
                            <span className="font-mono">{t('Bill')}: {u.purchaseNumber}</span>
                          )}
                          {u.soldInvoiceNumber && (
                            <span className="font-mono text-blue-700">
                              {t('Sold')}: {u.soldInvoiceNumber}{u.customerName ? ` (${u.customerName})` : ''}
                            </span>
                          )}
                          {u.seller?.name && (
                            <span>
                              {t('Seller')}: {u.seller.name}{u.seller.phone ? ` (${u.seller.phone})` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setCostTargetUnitId(isCostOpen ? '' : uid)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                            isCostOpen
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                          }`}
                        >
                          <LuWrench className="w-[15px] h-[15px]" />
                          <span>{t('Repair / Cost')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => (isEditingRow ? setEditingUnitId('') : startEditUnit(u))}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          title={t('Edit Unit')}
                        >
                          <LuPenLine className="w-[16px] h-[16px]" />
                        </button>
                        {!u.purchaseId && (u.status === 'in_stock' || u.status === 'damaged') && (
                          <button
                            type="button"
                            onClick={() => handleDeleteUnit(u)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title={t('Delete Unit')}
                          >
                            <LuTrash2 className="w-[16px] h-[16px]" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Edit Form */}
                    {isEditingRow && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        {isImei && (
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('SR No.')}</label>
                            <input
                              type="text"
                              value={editDraft.srNo || ''}
                              onChange={(e) => setEditDraft((p) => ({ ...p, srNo: e.target.value }))}
                              className="w-full px-2 py-1 bg-white border border-slate-200 rounded font-mono text-xs"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                            {isImei ? t('IMEI 1') : (normType === 'dual_serial' ? t('Srno-Indoor') : t('Serial Number'))}
                          </label>
                          <input
                            type="text"
                            value={editDraft.serialNumber}
                            onChange={(e) => setEditDraft((p) => ({ ...p, serialNumber: e.target.value }))}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded font-mono text-xs"
                          />
                        </div>
                        {(isImei || normType === 'dual_serial') && (
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                              {isImei ? t('IMEI 2') : t('Srno-Outdoor')}
                            </label>
                            <input
                              type="text"
                              value={editDraft.imei2}
                              onChange={(e) => setEditDraft((p) => ({ ...p, imei2: e.target.value }))}
                              className="w-full px-2 py-1 bg-white border border-slate-200 rounded font-mono text-xs"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('Battery %')}</label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={editDraft.batteryHealth}
                            onChange={(e) => setEditDraft((p) => ({ ...p, batteryHealth: e.target.value }))}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('Grade')}</label>
                          <select
                            value={editDraft.grade}
                            onChange={(e) => setEditDraft((p) => ({ ...p, grade: e.target.value }))}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded text-xs"
                          >
                            <option value="">-</option>
                            {UNIT_GRADES.map((g) => (
                              <option key={g} value={g}>{g}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('Warranty')}</label>
                          <select
                            value={editDraft.warrantyMonths}
                            onChange={(e) => setEditDraft((p) => ({ ...p, warrantyMonths: e.target.value }))}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded text-xs"
                          >
                            {WARRANTY_PRESETS.map((w) => (
                              <option key={w.months} value={w.months}>{t(w.label)}</option>
                            ))}
                          </select>
                        </div>
                        {u.status !== 'sold' && u.status !== 'returned_to_supplier' && (
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('Status')}</label>
                            <select
                              value={editDraft.status}
                              onChange={(e) => setEditDraft((p) => ({ ...p, status: e.target.value }))}
                              className="w-full px-2 py-1 bg-white border border-slate-200 rounded text-xs"
                            >
                              <option value="in_stock">{t('In Stock')}</option>
                              <option value="in_repair">{t('In Repair')}</option>
                              <option value="damaged">{t('Damaged')}</option>
                            </select>
                          </div>
                        )}
                        <div className="sm:col-span-2 flex items-end justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingUnitId('')}
                            className="px-2.5 py-1 rounded border border-slate-200 bg-white text-xs font-semibold cursor-pointer"
                          >
                            {t('Cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => handleSaveUnitEdit(uid)}
                            className="px-3 py-1 rounded bg-slate-900 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <LuCheck className="w-3.5 h-3.5" />
                            <span>{t('Save')}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Repair / Additional Costs Drawer */}
                    {isCostOpen && (
                      <div className="p-3 rounded-lg bg-amber-50/50 border border-amber-200 space-y-2.5">
                        {Array.isArray(u.costs) && u.costs.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-[10px] font-bold uppercase text-amber-800">{t('Recorded Unit Costs')}</p>
                            {u.costs.map((c) => (
                              <div key={c.id} className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded border border-amber-200/70">
                                <div className="flex items-center gap-2">
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold uppercase">
                                    {t(c.category)}
                                  </span>
                                  <span className="font-semibold text-slate-800">{c.title}</span>
                                  <span className="text-[10px] text-slate-400 font-mono">{formatDateShort(c.date)}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-slate-900">₹{Number(c.amount).toLocaleString('en-IN')}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCost(uid, c.id)}
                                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title={t('Remove cost')}
                                  >
                                    <LuTrash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <form onSubmit={handleAddCost} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('Type')}</label>
                            <select
                              value={costForm.category}
                              onChange={(e) => setCostForm((p) => ({ ...p, category: e.target.value }))}
                              className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                            >
                              {UNIT_COST_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>{t(cat)}</option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('Repair / Expense Title *')}</label>
                            <input
                              type="text"
                              value={costForm.title}
                              onChange={(e) => setCostForm((p) => ({ ...p, title: e.target.value }))}
                              placeholder={t('e.g. Display replaced, Battery change')}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('Amount (₹) *')}</label>
                            <input
                              type="number"
                              min="1"
                              step="any"
                              value={costForm.amount}
                              onChange={(e) => setCostForm((p) => ({ ...p, amount: e.target.value }))}
                              placeholder="1200"
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">{t('Mode')}</label>
                            <select
                              value={costForm.paymentMode}
                              onChange={(e) => setCostForm((p) => ({ ...p, paymentMode: e.target.value }))}
                              className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                            >
                              <option value="Cash">{t('Cash')}</option>
                              <option value="UPI">{t('UPI')}</option>
                              <option value="Bank Transfer">{t('Bank Transfer')}</option>
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <button
                              type="submit"
                              disabled={savingCost}
                              className="w-full px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs cursor-pointer disabled:opacity-60"
                            >
                              {savingCost ? t('Saving...') : t('Add Cost')}
                            </button>
                          </div>
                        </form>
                      </div>
                    )}
                    </div>
                  );
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

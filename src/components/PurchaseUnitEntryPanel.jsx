import React, { useEffect, useMemo, useState } from 'react';
import {
  LuCamera,
  LuCircleAlert,
  LuCircleCheckBig,
  LuPlus,
  LuTrash2
} from 'react-icons/lu';
import {
  ID_PROOF_TYPES,
  UNIT_GRADES,
  normalizeTrackingType,
  parseBulkIdentifierInput,
  validateUnitIdentifiers
} from '../../shared/unitTracking';
import { useTranslation } from '../context/LanguageContext';
import { VirtualizedTable } from './common/VirtualizedList';

function buildUnitsText(units = [], trackingType = 'none') {
  const normType = normalizeTrackingType(trackingType);
  const isImei = normType === 'imei';
  const hasSecondary = isImei || normType === 'dual_serial';
  return (units || [])
    .map((u) => {
      const p = String(u?.serialNumber || '').trim();
      const s = hasSecondary ? String(u?.imei2 || '').trim() : '';
      const sr = isImei ? String(u?.srNo || '').trim() : '';
      // Only emit complete rows so a partial edit never shifts values between
      // columns when the text is parsed again.
      if (!p) return '';
      if (isImei && sr) {
        return [sr, p, s].filter(Boolean).join(' | ');
      }
      return s ? `${p} | ${s}` : p;
    })
    .filter(Boolean)
    .join('\n');
}

export default function PurchaseUnitEntryPanel({
  row,
  trackingType,
  onUpdateRow,
  onOpenRowScanner,
  onCloneUsedRow,
  onAddUsedRowsBulk
}) {
  const { t } = useTranslation();
  const [usedBulkText, setUsedBulkText] = useState('');
  const normType = normalizeTrackingType(trackingType);
  const isImei = normType === 'imei';
  const isDualSerial = normType === 'dual_serial';
  const hasSecondary = isImei || isDualSerial;
  const condition = row.condition === 'used' ? 'used' : 'new';
  const qty = Math.max(1, Math.floor(Number(row.quantity) || 1));

  const unitRows = useMemo(
    () => (Array.isArray(row.units) ? row.units : []),
    [row.units]
  );

  const gridChecks = useMemo(() => {
    const seen = new Set();
    return unitRows.map((unit) => {
      const check = validateUnitIdentifiers({
        trackingType: normType,
        serialNumber: unit?.serialNumber || '',
        imei2: unit?.imei2 || '',
        srNo: unit?.srNo || ''
      });
      let error = check.error || '';
      if (!error) {
        const identifiers = [check.serialNumber, check.imei2, check.srNo].filter(Boolean);
        const duplicate = identifiers.find((identifier) => seen.has(identifier));
        if (duplicate) {
          error = `Duplicate identifier "${duplicate}"`;
        }
        identifiers.forEach((identifier) => seen.add(identifier));
      }
      return { ...check, ok: !error, error };
    });
  }, [unitRows, normType]);

  const hasUnitValue = (unit) =>
    Boolean(
      String(unit?.serialNumber || '').trim() ||
        String(unit?.imei2 || '').trim() ||
        String(unit?.srNo || '').trim()
    );

  const enteredCount = unitRows.filter(hasUnitValue).length;
  const validCount = gridChecks.filter((check, idx) => check.ok && hasUnitValue(unitRows[idx])).length;
  const invalidCount = gridChecks.filter(
    (check, idx) => !check.ok && hasUnitValue(unitRows[idx])
  ).length;

  // Auto-sync quantity with the number of serials/IMEIs entered, so the user
  // never has to click a button. Debounced and skipped while any entry is still
  // invalid, so typing a serial mid-way never changes the quantity.
  useEffect(() => {
    if (condition === 'used') return undefined;
    if (invalidCount > 0 || enteredCount === 0 || enteredCount === qty) return undefined;
    const timer = setTimeout(() => {
      onUpdateRow(row.rowKey, { quantity: enteredCount });
    }, 500);
    return () => clearTimeout(timer);
  }, [condition, invalidCount, enteredCount, qty, row.rowKey, onUpdateRow]);

  const usedUnit = (Array.isArray(row.units) && row.units[0]) || {
    serialNumber: '',
    imei2: '',
    srNo: '',
    batteryHealth: '',
    grade: 'A',
    sellerName: '',
    sellerPhone: '',
    sellerIdProofType: ID_PROOF_TYPES[0],
    sellerIdProofNumber: ''
  };

  const usedCheck = useMemo(
    () =>
      validateUnitIdentifiers({
        trackingType: normType,
        serialNumber: usedUnit.serialNumber,
        imei2: usedUnit.imei2,
        srNo: usedUnit.srNo
      }),
    [normType, usedUnit.serialNumber, usedUnit.imei2, usedUnit.srNo]
  );

  const updateBulkText = (nextText) => {
    const res = parseBulkIdentifierInput(nextText, normType);
    const nextUnits = res.entries.map((e) => ({
      serialNumber: e.serialNumber,
      imei2: e.imei2,
      srNo: e.srNo || '',
      batteryHealth: null,
      grade: '',
      sellerName: '',
      sellerPhone: '',
      sellerIdProofType: '',
      sellerIdProofNumber: ''
    }));
    onUpdateRow(row.rowKey, {
      bulkText: nextText,
      units: nextUnits
    });
  };

  const updateBulkGridCell = (idx, field, value) => {
    const currentUnits = Array.isArray(row.units) ? [...row.units] : [];
    while (currentUnits.length <= idx) {
      currentUnits.push({ serialNumber: '', imei2: '', srNo: '' });
    }
    currentUnits[idx] = { ...currentUnits[idx], [field]: value };
    onUpdateRow(row.rowKey, {
      units: currentUnits,
      bulkText: buildUnitsText(currentUnits, normType)
    });
  };

  const removeBulkGridRow = (idx) => {
    const currentUnits = (row.units || []).filter((_, i) => i !== idx);
    onUpdateRow(row.rowKey, {
      units: currentUnits,
      bulkText: buildUnitsText(currentUnits, normType)
    });
  };

  const usedBulkParse = useMemo(
    () => (usedBulkText.trim()
      ? parseBulkIdentifierInput(usedBulkText, normType)
      : { entries: [], validEntries: [], invalidEntries: [] }),
    [usedBulkText, normType]
  );

  const applyUsedBulkList = () => {
    if (!onAddUsedRowsBulk || usedBulkParse.validEntries.length === 0) return;
    onAddUsedRowsBulk(row, usedBulkParse.validEntries);
    setUsedBulkText('');
  };

  const updateUsedField = (field, value) => {
    const nextUsed = { ...usedUnit, [field]: value };
    onUpdateRow(row.rowKey, {
      quantity: 1,
      units: [nextUsed],
      bulkText: [isImei ? nextUsed.srNo : '', nextUsed.serialNumber, hasSecondary ? nextUsed.imei2 : '']
        .filter(Boolean)
        .join(' | ')
    });
  };

  if (condition === 'used') {
    return (
      <div className="p-3 bg-amber-50/50 border border-amber-200 rounded-xl space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold text-[10px] uppercase border border-amber-300">
              {isImei
                ? t('Used Mobile • 1 Row = 1 Phone')
                : (isDualSerial ? t('Used AC • 1 Row = 1 Unit') : t('Used Unit • 1 Row = 1 Unit'))}
            </span>
            {usedUnit.serialNumber ? (
              usedCheck.ok ? (
                <span className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                  <LuCircleCheckBig className="w-3.5 h-3.5" />
                  {isImei ? t('Valid Luhn IMEI') : t('Valid Serial')}
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-rose-600 flex items-center gap-1">
                  <LuCircleAlert className="w-3.5 h-3.5" />
                  {usedCheck.error}
                </span>
              )
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenRowScanner(row.rowKey)}
              className="px-2.5 py-1 rounded-lg border border-amber-300 bg-white text-amber-900 hover:bg-amber-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <LuCamera className="w-3.5 h-3.5" />
              <span>{isImei ? t('Scan IMEI') : t('Scan Serial')}</span>
            </button>
            <button
              type="button"
              onClick={() => onCloneUsedRow(row)}
              className="px-2.5 py-1 rounded-lg bg-slate-900 text-white hover:bg-slate-800 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <LuPlus className="w-3.5 h-3.5" />
              <span>{t('Add Another Used Phone')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {isImei && (
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                {t('SR No. *')}
              </label>
              <input
                type="text"
                value={usedUnit.srNo || ''}
                onChange={(e) => updateUsedField('srNo', e.target.value)}
                placeholder="C02X1234ABCD"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
              />
            </div>
          )}
          <div>
            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
              {isImei
                ? t('IMEI 1 (15 digits) *')
                : (isDualSerial ? t('Srno-Indoor *') : t('Serial Number *'))}
            </label>
            <input
              type="text"
              value={usedUnit.serialNumber || ''}
              onChange={(e) => updateUsedField('serialNumber', e.target.value)}
              placeholder={isImei ? '356938035643809' : (isDualSerial ? 'IND-001' : 'TVSN-001')}
              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
            />
          </div>
          {hasSecondary && (
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                {isImei ? t('IMEI 2 (Optional)') : t('Srno-Outdoor (Optional)')}
              </label>
              <input
                type="text"
                value={usedUnit.imei2 || ''}
                onChange={(e) => updateUsedField('imei2', e.target.value)}
                placeholder={isImei ? '356938035643817' : 'OUT-001'}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                {t('Battery %')}
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={usedUnit.batteryHealth ?? ''}
                onChange={(e) => updateUsedField('batteryHealth', e.target.value)}
                placeholder="88"
                className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                {t('Grade')}
              </label>
              <select
                value={usedUnit.grade || 'A'}
                onChange={(e) => updateUsedField('grade', e.target.value)}
                className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
              >
                {UNIT_GRADES.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
              {t('Seller Name')}
            </label>
            <input
              type="text"
              value={usedUnit.sellerName || ''}
              onChange={(e) => updateUsedField('sellerName', e.target.value)}
              placeholder={t('Customer / Seller name')}
              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
              {t('Seller Mobile')}
            </label>
            <input
              type="tel"
              value={usedUnit.sellerPhone || ''}
              onChange={(e) => updateUsedField('sellerPhone', e.target.value)}
              placeholder="9876543210"
              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
            />
          </div>
          <div className="flex items-end">
            <p className="text-[10px] text-amber-800 leading-snug">
              {t('Rate is starting cost; add repair costs later via Inventory → Manage IMEI.')}
            </p>
          </div>
        </div>

        {/* Bulk Paste / Scan List — one used row per pasted line */}
        <div className="pt-2 mt-1 border-t border-amber-200/70 grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 space-y-1">
            <label className="block text-[10px] font-semibold text-slate-600">
              {isImei
                ? t('Paste / Scan IMEI List (one per line; SR No. | IMEI 1 | IMEI 2)')
                : (isDualSerial
                    ? t('Paste / Scan AC Serials (one per line; Srno-Indoor | Srno-Outdoor)')
                    : t('Paste / Scan Serial Numbers (one per line or comma-separated)'))}
            </label>
            <textarea
              rows={3}
              value={usedBulkText}
              onChange={(e) => setUsedBulkText(e.target.value)}
              placeholder={
                isImei
                  ? 'C02X9988 | 356938035643809 | 356938035643817\nC02X9989 | 352099001761481 | 352099001761499'
                  : (isDualSerial ? 'IND-001 | OUT-001\nIND-002 | OUT-002' : 'SN001, SN002, SN003')
              }
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg font-mono text-xs focus:outline-hidden"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={applyUsedBulkList}
                disabled={usedBulkParse.validEntries.length === 0}
                className="px-2.5 py-1 rounded-lg bg-amber-600 text-white hover:bg-amber-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t('Add {{count}} Used Phone(s)', { count: usedBulkParse.validEntries.length })}
              </button>
              {usedBulkParse.invalidEntries.length > 0 && (
                <span className="text-[10px] text-rose-600 font-semibold" title={usedBulkParse.invalidEntries.map((e) => `#${e.lineNumber}: ${e.error}`).join('\n')}>
                  {t('{{count}} invalid / duplicate', { count: usedBulkParse.invalidEntries.length })}
                </span>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <VirtualizedTable
              items={usedBulkParse.entries}
              estimateSize={28}
              getItemKey={(entry, idx) => `${entry.lineNumber}_${idx}`}
              colSpan={hasSecondary ? (isImei ? 5 : 4) : 3}
              maxHeight="10rem"
              ariaLabel={t('Pasted Used Units')}
              tableClassName="w-full text-left border-collapse text-[11px]"
              bodyClassName="divide-y divide-slate-100"
              rowClassName={(entry) => (entry.valid ? '' : 'bg-rose-50/50')}
              emptyContent={
                <div className="px-2 py-3 text-[10px] text-slate-400">
                  {t('Pasted list will appear here — one used row per line.')}
                </div>
              }
              header={
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold sticky top-0 z-10">
                  <tr>
                    <th className="px-2 py-1.5 w-8">#</th>
                    {isImei && <th className="px-2 py-1.5">{t('SR No. *')}</th>}
                    <th className="px-2 py-1.5">
                      {isImei ? t('IMEI 1') : (isDualSerial ? t('Srno-Indoor') : t('Serial No.'))}
                    </th>
                    {hasSecondary && (
                      <th className="px-2 py-1.5">
                        {isImei ? t('IMEI 2 (Optional)') : t('Srno-Outdoor (Optional)')}
                      </th>
                    )}
                    <th className="px-2 py-1.5">{t('Check')}</th>
                  </tr>
                </thead>
              }
              renderCells={(entry, idx) => (
                <>
                  <td className="px-2 py-1 font-mono text-slate-400">{idx + 1}</td>
                  {isImei && <td className="px-2 py-1 font-mono">{entry.srNo || '—'}</td>}
                  <td className="px-2 py-1 font-mono">{entry.serialNumber || '—'}</td>
                  {hasSecondary && <td className="px-2 py-1 font-mono">{entry.imei2 || '—'}</td>}
                  <td className="px-2 py-1">
                    {entry.valid ? (
                      <span className="text-[10px] text-emerald-700 font-semibold">{t('OK')}</span>
                    ) : (
                      <span className="text-[10px] text-rose-600 font-semibold" title={entry.error}>
                        {entry.error}
                      </span>
                    )}
                  </td>
                </>
              )}
            />
          </div>
        </div>
      </div>
    );
  }

  const countMatches = validCount === qty && invalidCount === 0;

  return (
    <div className="p-3 bg-sky-50/50 border border-sky-200 rounded-xl space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold border flex items-center gap-1 ${
            countMatches
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-rose-50 text-rose-700 border-rose-200'
          }`}>
            {countMatches ? <LuCircleCheckBig className="w-3.5 h-3.5" /> : <LuCircleAlert className="w-3.5 h-3.5" />}
            {isImei
              ? t('IMEI Entered: {{entered}} / Qty: {{qty}}', { entered: validCount, qty })
              : (isDualSerial
                  ? t('AC Units Entered: {{entered}} / Qty: {{qty}}', { entered: validCount, qty })
                  : t('Serials Entered: {{entered}} / Qty: {{qty}}', { entered: validCount, qty }))}
          </span>
          {invalidCount > 0 && (
            <span className="text-[11px] font-semibold text-rose-600">
              {t('{{count}} invalid / duplicate', { count: invalidCount })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenRowScanner(row.rowKey)}
            className="px-2.5 py-1 rounded-lg border border-sky-300 bg-white text-sky-800 hover:bg-sky-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <LuCamera className="w-3.5 h-3.5" />
            <span>{isImei ? t('Scan IMEI') : t('Scan Serial')}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Bulk Paste Box */}
        <div className="lg:col-span-5 space-y-1">
          <label className="block text-[10px] font-semibold text-slate-600">
            {isImei
              ? t('Paste / Scan IMEI List (one per line; SR No. | IMEI 1 | IMEI 2)')
              : (isDualSerial
                  ? t('Paste / Scan AC Serials (one per line; Srno-Indoor | Srno-Outdoor)')
                  : t('Paste / Scan Serial Numbers (one per line or comma-separated)'))}
          </label>
          <textarea
            rows={Math.min(6, Math.max(3, qty))}
            value={row.bulkText || ''}
            onChange={(e) => updateBulkText(e.target.value)}
            placeholder={
              isImei
                ? 'C02X9988 | 356938035643809 | 356938035643817\nC02X9989 | 352099001761481 | 352099001761499'
                : (isDualSerial ? 'IND-001 | OUT-001\nIND-002 | OUT-002' : 'SN001, SN002, SN003')
            }
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg font-mono text-xs focus:outline-hidden"
          />
        </div>

        {/* Excel-style Grid Preview */}
        <div className="lg:col-span-7 overflow-x-auto bg-white border border-slate-200 rounded-lg max-h-48 overflow-y-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold sticky top-0">
              <tr>
                <th className="px-2 py-1.5 w-8">#</th>
                {isImei && <th className="px-2 py-1.5">{t('SR No. *')}</th>}
                <th className="px-2 py-1.5">
                  {isImei ? t('IMEI 1') : (isDualSerial ? t('Srno-Indoor') : t('Serial No.'))}
                </th>
                {hasSecondary && (
                  <th className="px-2 py-1.5">
                    {isImei ? t('IMEI 2 (Optional)') : t('Srno-Outdoor (Optional)')}
                  </th>
                )}
                <th className="px-2 py-1.5">{t('Check')}</th>
                <th className="px-1.5 py-1.5 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {Array.from({ length: Math.max(qty, unitRows.length) }).map((_, idx) => {
                const rawUnit = unitRows[idx] || {};
                const check = gridChecks[idx];
                const hasValue = hasUnitValue(rawUnit);
                return (
                  <tr key={idx} className={!hasValue ? 'bg-slate-50/40' : check?.ok ? '' : 'bg-rose-50/50'}>
                    <td className="px-2 py-1 font-mono text-slate-400">{idx + 1}</td>
                    {isImei && (
                      <td className="px-2 py-1">
                        <input
                          type="text"
                          value={rawUnit.srNo || ''}
                          onChange={(e) => updateBulkGridCell(idx, 'srNo', e.target.value)}
                          placeholder={t('SR No.')}
                          className="w-full px-1.5 py-0.5 border border-slate-200 rounded font-mono text-[11px]"
                        />
                      </td>
                    )}
                    <td className="px-2 py-1">
                      <input
                        type="text"
                        value={rawUnit.serialNumber || ''}
                        onChange={(e) => updateBulkGridCell(idx, 'serialNumber', e.target.value)}
                        placeholder={isImei ? '15-digit IMEI 1' : (isDualSerial ? 'Srno-Indoor' : 'Serial No.')}
                        className="w-full px-1.5 py-0.5 border border-slate-200 rounded font-mono text-[11px]"
                      />
                    </td>
                    {hasSecondary && (
                      <td className="px-2 py-1">
                        <input
                          type="text"
                          value={rawUnit.imei2 || ''}
                          onChange={(e) => updateBulkGridCell(idx, 'imei2', e.target.value)}
                          placeholder={isImei ? 'IMEI 2' : 'Srno-Outdoor'}
                          className="w-full px-1.5 py-0.5 border border-slate-200 rounded font-mono text-[11px]"
                        />
                      </td>
                    )}
                    <td className="px-2 py-1">
                      {!hasValue ? (
                        <span className="text-[10px] text-amber-600 font-medium">{t('Pending')}</span>
                      ) : check?.ok ? (
                        <span className="text-[10px] text-emerald-700 font-semibold">{t('OK')}</span>
                      ) : (
                        <span className="text-[10px] text-rose-600 font-semibold" title={check?.error}>
                          {check?.error}
                        </span>
                      )}
                    </td>
                    <td className="px-1.5 py-1 text-center">
                      {hasValue && (
                        <button
                          type="button"
                          onClick={() => removeBulkGridRow(idx)}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <LuTrash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

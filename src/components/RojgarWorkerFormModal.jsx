import React, { useEffect, useMemo, useState } from 'react';
import {
  LuX,
  LuUpload,
  LuTrash2,
  LuCamera,
  LuFileText,
  LuEye,
  LuLoaderCircle,
  LuTriangleAlert,
  LuSparkles
} from 'react-icons/lu';
import { useTranslation } from '../context/LanguageContext';
import {
  ROJGAR_PAYMENT_MODES,
  computeRojgarDeductions,
  computeShiftHours,
  formatRojgarIsoDate
} from '../../shared/rojgarAutomation';
import {
  formatFileSize,
  prepareWorkerDocument,
  prepareWorkerPhoto
} from '../utils/employeeDocuments';
import { uploadToS3IfEnabled } from '../utils/s3Upload';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { Skeleton } from './common/Skeleton';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import { apiClient, getApiData } from '../utils/apiClient';

const INPUT_CLASS =
  'w-full px-3 py-2 border border-gray-200 rounded-xl text-xs bg-white focus:outline-hidden focus:border-gray-900';
const MONO_INPUT_CLASS = `${INPUT_CLASS} font-mono`;

const WORKER_TABS = [
  { id: 'personal', label: 'Personal' },
  { id: 'employment', label: 'Employment & Shift' },
  { id: 'statutory', label: 'Statutory & Bank' },
  { id: 'deductions', label: 'Salary & Deductions' },
  { id: 'documents', label: 'Documents' }
];

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const SHIFT_PRESETS = ['General', 'Morning', 'Evening', 'Night', 'Part Time'];

function todayIso() {
  return formatRojgarIsoDate(new Date());
}

function emptyForm() {
  return {
    name: '',
    employeeCode: '',
    phone: '',
    roleTitle: 'Helper',
    department: '',
    gender: '',
    bloodGroup: '',
    birthDate: '',
    anniversaryDate: '',
    address: '',
    photoUrl: '',
    isConsultant: false,
    wageType: 'DAILY',
    wageRate: '',
    monthlyWorkingDays: '30',
    salaryPaymentMode: 'Cash',
    salaryAccountId: '',
    shiftName: 'General',
    shiftInTime: '09:00',
    shiftOutTime: '18:00',
    noAttendanceCheck: false,
    allowedLateMinutes: '0',
    allowedEarlyMinutes: '0',
    panNo: '',
    aadhaarNo: '',
    uanNo: '',
    pfNo: '',
    esicNo: '',
    pfJoiningDate: '',
    bankName: '',
    bankAccountHolder: '',
    bankAccountNumber: '',
    bankIfsc: '',
    bankBranch: '',
    ptEnabled: false,
    ptAmount: '200',
    pfEnabled: false,
    pfPercent: '12',
    pfWageCeiling: '15000',
    tdsEnabled: false,
    tdsPercent: '0',
    esicEnabled: false,
    esicPercent: '0.75',
    esicWageCeiling: '21000',
    loanEnabled: false,
    loanInstallment: '0',
    openingBalance: '',
    joiningDate: todayIso(),
    status: 'ACTIVE',
    notes: ''
  };
}

function dateInputValue(value) {
  return value ? formatRojgarIsoDate(value) : '';
}

function numberString(value, fallback = '') {
  if (value === null || value === undefined || value === '') return String(fallback);
  return String(value);
}

function workerToForm(worker) {
  const base = emptyForm();
  if (!worker) return base;
  return {
    ...base,
    name: worker.name || '',
    employeeCode: worker.employeeCode || '',
    phone: worker.phone || '',
    roleTitle: worker.roleTitle || 'Helper',
    department: worker.department || '',
    gender: worker.gender || '',
    bloodGroup: worker.bloodGroup || '',
    birthDate: dateInputValue(worker.birthDate),
    anniversaryDate: dateInputValue(worker.anniversaryDate),
    address: worker.address || '',
    photoUrl: worker.photoUrl || '',
    isConsultant: Boolean(worker.isConsultant),
    wageType: worker.wageType || 'DAILY',
    wageRate: numberString(worker.wageRate),
    monthlyWorkingDays: numberString(worker.monthlyWorkingDays, 30),
    salaryPaymentMode: worker.salaryPaymentMode || 'Cash',
    salaryAccountId: worker.salaryAccountId || '',
    shiftName: worker.shiftName || 'General',
    shiftInTime: worker.shiftInTime || '09:00',
    shiftOutTime: worker.shiftOutTime || '18:00',
    noAttendanceCheck: Boolean(worker.noAttendanceCheck),
    allowedLateMinutes: numberString(worker.allowedLateMinutes, 0),
    allowedEarlyMinutes: numberString(worker.allowedEarlyMinutes, 0),
    panNo: worker.panNo || '',
    aadhaarNo: worker.aadhaarNo || '',
    uanNo: worker.uanNo || '',
    pfNo: worker.pfNo || '',
    esicNo: worker.esicNo || '',
    pfJoiningDate: dateInputValue(worker.pfJoiningDate),
    bankName: worker.bankName || '',
    bankAccountHolder: worker.bankAccountHolder || '',
    bankAccountNumber: worker.bankAccountNumber || '',
    bankIfsc: worker.bankIfsc || '',
    bankBranch: worker.bankBranch || '',
    ptEnabled: Boolean(worker.ptEnabled),
    ptAmount: numberString(worker.ptAmount, 200),
    pfEnabled: Boolean(worker.pfEnabled),
    pfPercent: numberString(worker.pfPercent, 12),
    pfWageCeiling: numberString(worker.pfWageCeiling, 15000),
    tdsEnabled: Boolean(worker.tdsEnabled),
    tdsPercent: numberString(worker.tdsPercent, 0),
    esicEnabled: Boolean(worker.esicEnabled),
    esicPercent: numberString(worker.esicPercent, 0.75),
    esicWageCeiling: numberString(worker.esicWageCeiling, 21000),
    loanEnabled: Boolean(worker.loanEnabled),
    loanInstallment: numberString(worker.loanInstallment, 0),
    openingBalance: numberString(worker.openingBalance, 0),
    joiningDate: dateInputValue(worker.joiningDate || worker.createdAt) || todayIso(),
    status: worker.status || 'ACTIVE',
    notes: worker.notes || ''
  };
}

function Field({ label, required = false, hint, children, className = '' }) {
  return (
    <div className={className}>
      <label className="block font-semibold text-gray-700 mb-1">
        {label}
        {required ? ' *' : ''}
      </label>
      {children}
      {hint ? <p className="text-[10px] text-gray-400 mt-1">{hint}</p> : null}
    </div>
  );
}

function CheckboxRow({ checked, onChange, title, description, children }) {
  return (
    <div
      className={`rounded-xl border p-3 transition-colors ${
        checked ? 'border-gray-900 bg-gray-50/70' : 'border-gray-200 bg-white'
      }`}
    >
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 accent-gray-900"
        />
        <div className="min-w-0">
          <div className="font-semibold text-gray-900">{title}</div>
          {description ? <div className="text-[10.5px] text-gray-500">{description}</div> : null}
        </div>
      </label>
      {checked && children ? <div className="mt-2.5 pl-6">{children}</div> : null}
    </div>
  );
}

function formatCurrency(value) {
  return `₹${(Number(value) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function guessDocumentKind(fileName) {
  const name = String(fileName || '').toLowerCase();
  if (name.includes('aadhaar') || name.includes('adhar')) return 'AADHAAR';
  if (name.includes('pan')) return 'PAN';
  if (name.includes('bank') || name.includes('passbook') || name.includes('cheque')) return 'BANK';
  return 'OTHER';
}

export default function RojgarWorkerFormModal({
  worker,
  documents = [],
  documentsLoading = false,
  financialAccounts = [],
  saving = false,
  onClose,
  onSave
}) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState('personal');
  const [form, setForm] = useState(() => workerToForm(worker));
  const [existingDocs, setExistingDocs] = useState(() => (Array.isArray(documents) ? documents : []));
  const [removedDocIds, setRemovedDocIds] = useState([]);
  const [pendingDocs, setPendingDocs] = useState([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [docsBusy, setDocsBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setExistingDocs(Array.isArray(documents) ? documents : []);
  }, [documents]);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const shiftHours = useMemo(
    () => computeShiftHours(form.shiftInTime, form.shiftOutTime),
    [form.shiftInTime, form.shiftOutTime]
  );

  const deductionPreview = useMemo(
    () =>
      computeRojgarDeductions({
        wageType: form.wageType,
        wageRate: Number(form.wageRate) || 0,
        monthlyWorkingDays: Number(form.monthlyWorkingDays) || 30,
        shiftHours,
        ptEnabled: form.ptEnabled,
        ptAmount: Number(form.ptAmount) || 0,
        pfEnabled: form.pfEnabled,
        pfPercent: Number(form.pfPercent) || 0,
        pfWageCeiling: Number(form.pfWageCeiling) || 0,
        tdsEnabled: form.tdsEnabled,
        tdsPercent: Number(form.tdsPercent) || 0,
        esicEnabled: form.esicEnabled,
        esicPercent: Number(form.esicPercent) || 0,
        esicWageCeiling: Number(form.esicWageCeiling) || 0,
        loanEnabled: form.loanEnabled,
        loanInstallment: Number(form.loanInstallment) || 0
      }),
    [form, shiftHours]
  );

  const visibleExistingDocs = existingDocs.filter(
    (doc) => !removedDocIds.includes(String(doc.id || doc._id))
  );

  const handlePhotoFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setPhotoBusy(true);
    try {
      const dataUrl = await prepareWorkerPhoto(file);
      const uploaded = await uploadToS3IfEnabled({
        scope: 'worker_photo',
        dataUrl,
        fileName: file?.name || 'worker-photo.jpg'
      });
      setField('photoUrl', uploaded.directUpload ? uploaded.previewUrl : dataUrl);
    } catch (err) {
      setError(err.message || t('Could not process the selected photo.'));
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleDocumentFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;

    setError('');
    setDocsBusy(true);
    const added = [];
    const failures = [];
    for (const file of files) {
      try {
        const prepared = await prepareWorkerDocument(file);
        added.push({
          ...prepared,
          kind: guessDocumentKind(file.name),
          name: file.name.replace(/\.[^.]+$/, '') || 'Document',
          isPending: true
        });
      } catch (err) {
        failures.push(`${file.name}: ${err.message}`);
      }
    }
    if (added.length > 0) {
      setPendingDocs((prev) => [...prev, ...added]);
    }
    if (failures.length > 0) {
      setError(failures.join(' '));
    }
    setDocsBusy(false);
  };

  const handleRemoveExistingDoc = (doc) => {
    const docId = String(doc.id || doc._id);
    setRemovedDocIds((prev) => (prev.includes(docId) ? prev : [...prev, docId]));
  };

  const [viewingDocId, setViewingDocId] = useState('');

  const handleViewDocument = async (doc) => {
    const wid = worker?.id || worker?._id;
    const docId = String(doc.id || doc._id);
    if (!wid || !docId) return;
    setViewingDocId(docId);
    setError('');
    try {
      const token = localStorage.getItem('ezo_token');
      const res = await apiClient.get(`/api/rojgar/workers/${wid}/documents/${docId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const data = getApiData(res);
      const docUrl = data?.document?.url || '';
      if (res.ok && docUrl) {
        window.open(docUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      const dataUrl = data?.document?.dataUrl || '';
      const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
      if (!res.ok || !match) {
        throw new Error(t('Could not open this document.'));
      }
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: match[1] }));
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setError(err.message || t('Could not open this document.'));
    } finally {
      setViewingDocId('');
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!form.name.trim()) {
      setActiveTab('personal');
      setError(t('Worker name is required.'));
      return;
    }
    setError('');

    const salaryAccount = resolveSelectedAccountPayload(
      financialAccounts,
      form.salaryPaymentMode,
      form.salaryAccountId
    );

    const payload = {
      name: form.name.trim(),
      employeeCode: form.employeeCode.trim(),
      phone: form.phone.trim(),
      roleTitle: form.roleTitle.trim() || 'Helper',
      department: form.department.trim(),
      gender: form.gender,
      bloodGroup: form.bloodGroup,
      birthDate: form.birthDate,
      anniversaryDate: form.anniversaryDate,
      address: form.address.trim(),
      photoUrl: form.photoUrl,
      isConsultant: Boolean(form.isConsultant),
      wageType: form.wageType,
      wageRate: Math.max(0, Number(form.wageRate) || 0),
      monthlyWorkingDays: Math.max(1, Math.min(31, Number(form.monthlyWorkingDays) || 30)),
      salaryPaymentMode: form.salaryPaymentMode,
      salaryAccountId: salaryAccount.paymentAccountId,
      salaryAccountName: salaryAccount.paymentAccountName,
      shiftName: form.shiftName.trim() || 'General',
      shiftInTime: form.shiftInTime || '09:00',
      shiftOutTime: form.shiftOutTime || '18:00',
      noAttendanceCheck: Boolean(form.noAttendanceCheck),
      allowedLateMinutes: Math.max(0, Math.min(240, Math.round(Number(form.allowedLateMinutes) || 0))),
      allowedEarlyMinutes: Math.max(0, Math.min(240, Math.round(Number(form.allowedEarlyMinutes) || 0))),
      panNo: form.panNo.trim().toUpperCase(),
      aadhaarNo: form.aadhaarNo.trim(),
      uanNo: form.uanNo.trim(),
      pfNo: form.pfNo.trim(),
      esicNo: form.esicNo.trim(),
      pfJoiningDate: form.pfJoiningDate,
      bankName: form.bankName.trim(),
      bankAccountHolder: form.bankAccountHolder.trim(),
      bankAccountNumber: form.bankAccountNumber.trim(),
      bankIfsc: form.bankIfsc.trim().toUpperCase(),
      bankBranch: form.bankBranch.trim(),
      ptEnabled: Boolean(form.ptEnabled),
      ptAmount: Math.max(0, Number(form.ptAmount) || 0),
      pfEnabled: Boolean(form.pfEnabled),
      pfPercent: Math.max(0, Math.min(100, Number(form.pfPercent) || 0)),
      pfWageCeiling: Math.max(0, Number(form.pfWageCeiling) || 0),
      tdsEnabled: Boolean(form.tdsEnabled),
      tdsPercent: Math.max(0, Math.min(100, Number(form.tdsPercent) || 0)),
      esicEnabled: Boolean(form.esicEnabled),
      esicPercent: Math.max(0, Math.min(100, Number(form.esicPercent) || 0)),
      esicWageCeiling: Math.max(0, Number(form.esicWageCeiling) || 0),
      loanEnabled: Boolean(form.loanEnabled),
      loanInstallment: Math.max(0, Number(form.loanInstallment) || 0),
      openingBalance: Number(form.openingBalance) || 0,
      joiningDate: form.joiningDate,
      status: form.status,
      notes: form.notes.trim()
    };

    onSave?.({
      payload,
      pendingDocuments: pendingDocs,
      removedDocumentIds: removedDocIds
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl border border-gray-200 max-w-3xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[94dvh]">
        <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between bg-gray-50/70 shrink-0">
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              {worker ? t('Edit Worker') : t('Add New Worker')}
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {t('Complete employee profile, statutory details, shift and salary structure.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer"
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        <div className="flex overflow-x-auto border-b border-gray-200 bg-white shrink-0">
          {WORKER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2.5 text-[11px] font-semibold whitespace-nowrap border-b-2 cursor-pointer transition-colors ${
                activeTab === tab.id
                  ? 'border-gray-900 text-gray-900'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              {t(tab.label)}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="p-5 space-y-4 overflow-y-auto text-xs flex-1">
            {error ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
                <LuTriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            ) : null}

            {activeTab === 'personal' ? (
              <>
                <div className="flex flex-col sm:flex-row gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-20 aspect-[7/9] rounded-xl border border-gray-200 bg-gray-50 overflow-hidden flex items-center justify-center shrink-0">
                      {form.photoUrl ? (
                        <img src={form.photoUrl} alt={t('Worker photo')} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                      ) : (
                        <LuCamera className="w-7 h-7 text-gray-300" />
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer">
                        {photoBusy ? (
                          <LuLoaderCircle className="w-4 h-4 animate-spin" />
                        ) : (
                          <LuUpload className="w-4 h-4" />
                        )}
                        {t('Upload Photo')}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={handlePhotoFile}
                          disabled={photoBusy}
                        />
                      </label>
                      {form.photoUrl ? (
                        <button
                          type="button"
                          onClick={() => setField('photoUrl', '')}
                          className="block text-[10.5px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                        >
                          {t('Remove photo')}
                        </button>
                      ) : null}
                      <p className="text-[10px] text-gray-400">{t('JPG/PNG, resized automatically.')}</p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label={t('Worker Name')} required>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setField('name', e.target.value)}
                      placeholder={t('e.g. Rameshbhai Patel')}
                      className={INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Employee Code')} hint={worker ? '' : t('Leave blank to auto-generate')}>
                    <input
                      type="text"
                      value={form.employeeCode}
                      onChange={(e) => setField('employeeCode', e.target.value.toUpperCase())}
                      placeholder={t('EMP-1001')}
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Phone Number')}>
                    <input
                      type="text"
                      value={form.phone}
                      onChange={(e) => setField('phone', e.target.value)}
                      placeholder="9876543210"
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Work Role / Designation')}>
                    <input
                      type="text"
                      value={form.roleTitle}
                      onChange={(e) => setField('roleTitle', e.target.value)}
                      placeholder={t('Helper, Karigar, Driver...')}
                      className={INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Department')}>
                    <input
                      type="text"
                      value={form.department}
                      onChange={(e) => setField('department', e.target.value)}
                      placeholder={t('Production, Sales, Accounts...')}
                      className={INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Gender')}>
                    <select
                      value={form.gender}
                      onChange={(e) => setField('gender', e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option value="">{t('Select')}</option>
                      <option value="MALE">{t('Male')}</option>
                      <option value="FEMALE">{t('Female')}</option>
                      <option value="OTHER">{t('Other')}</option>
                    </select>
                  </Field>
                  <Field label={t('Blood Group')}>
                    <select
                      value={form.bloodGroup}
                      onChange={(e) => setField('bloodGroup', e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option value="">{t('Select')}</option>
                      {BLOOD_GROUPS.map((group) => (
                        <option key={group} value={group}>
                          {group}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('Date of Birth')}>
                    <input
                      type="date"
                      value={form.birthDate}
                      onChange={(e) => setField('birthDate', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Anniversary Date')}>
                    <input
                      type="date"
                      value={form.anniversaryDate}
                      onChange={(e) => setField('anniversaryDate', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Joining Date')}>
                    <input
                      type="date"
                      value={form.joiningDate}
                      onChange={(e) => setField('joiningDate', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </Field>
                </div>

                <Field label={t('Address')}>
                  <textarea
                    rows={2}
                    value={form.address}
                    onChange={(e) => setField('address', e.target.value)}
                    placeholder={t('Full residential address')}
                    className={INPUT_CLASS}
                  />
                </Field>

                <label className="flex items-start gap-2.5 rounded-xl border border-gray-200 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isConsultant}
                    onChange={(e) => setField('isConsultant', e.target.checked)}
                    className="mt-0.5 accent-gray-900"
                  />
                  <div>
                    <div className="font-semibold text-gray-900">{t('Consultant')}</div>
                    <div className="text-[10.5px] text-gray-500">
                      {t('Mark if this person is engaged as an external consultant instead of a regular employee.')}
                    </div>
                  </div>
                </label>
              </>
            ) : null}

            {activeTab === 'employment' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label={t('Wage Type')}>
                    <select
                      value={form.wageType}
                      onChange={(e) => setField('wageType', e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option value="DAILY">{t('Daily Wage (Roj)')}</option>
                      <option value="MONTHLY">{t('Monthly Salary (Pagar)')}</option>
                      <option value="HOURLY">{t('Hourly Wage')}</option>
                    </select>
                  </Field>
                  <Field
                    label={
                      form.wageType === 'MONTHLY'
                        ? t('Monthly Salary (₹)')
                        : form.wageType === 'HOURLY'
                          ? t('Hourly Rate (₹)')
                          : t('Daily Rate (₹)')
                    }
                  >
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.wageRate}
                      onChange={(e) => setField('wageRate', e.target.value)}
                      placeholder="500"
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Working Days / Month')}>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={form.monthlyWorkingDays}
                      onChange={(e) => setField('monthlyWorkingDays', e.target.value)}
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Salary Payment Mode')}>
                    <select
                      value={form.salaryPaymentMode}
                      onChange={(e) => setField('salaryPaymentMode', e.target.value)}
                      className={INPUT_CLASS}
                    >
                      {ROJGAR_PAYMENT_MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {t(mode)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('Status')}>
                    <select
                      value={form.status}
                      onChange={(e) => setField('status', e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option value="ACTIVE">{t('Active')}</option>
                      <option value="INACTIVE">{t('Inactive')}</option>
                    </select>
                  </Field>
                  <Field label={t('Opening Balance (₹)')} hint={t('+ Due to worker, - Upad given')}>
                    <input
                      type="number"
                      step="0.01"
                      value={form.openingBalance}
                      onChange={(e) => setField('openingBalance', e.target.value)}
                      placeholder="0"
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                </div>

                <PaymentAccountSelector
                  className="max-w-sm"
                  financialAccounts={financialAccounts}
                  paymentMode={form.salaryPaymentMode}
                  accountId={form.salaryAccountId}
                  onChangeAccountId={(id) => setField('salaryAccountId', id)}
                />

                <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-gray-900">{t('Shift & Attendance')}</h4>
                    <span className="text-[10.5px] font-semibold text-gray-500">
                      {t('{{hours}} hours per shift', { hours: shiftHours })}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label={t('Shift')}>
                      <input
                        type="text"
                        list="rojgar-shift-presets"
                        value={form.shiftName}
                        onChange={(e) => setField('shiftName', e.target.value)}
                        placeholder={t('General, Morning, Night...')}
                        className={INPUT_CLASS}
                      />
                      <datalist id="rojgar-shift-presets">
                        {SHIFT_PRESETS.map((preset) => (
                          <option key={preset} value={preset} />
                        ))}
                      </datalist>
                    </Field>
                    <Field label={t('Shift Timing IN')}>
                      <input
                        type="time"
                        value={form.shiftInTime}
                        onChange={(e) => setField('shiftInTime', e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </Field>
                    <Field label={t('Shift Timing OUT')}>
                      <input
                        type="time"
                        value={form.shiftOutTime}
                        onChange={(e) => setField('shiftOutTime', e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </Field>
                    <Field label={t('Allowed Minutes Late')}>
                      <input
                        type="number"
                        min="0"
                        max="240"
                        value={form.allowedLateMinutes}
                        onChange={(e) => setField('allowedLateMinutes', e.target.value)}
                        className={MONO_INPUT_CLASS}
                      />
                    </Field>
                    <Field label={t('Allowed Minutes Early')}>
                      <input
                        type="number"
                        min="0"
                        max="240"
                        value={form.allowedEarlyMinutes}
                        onChange={(e) => setField('allowedEarlyMinutes', e.target.value)}
                        className={MONO_INPUT_CLASS}
                      />
                    </Field>
                  </div>
                  <label className="flex items-start gap-2.5 rounded-xl border border-gray-200 bg-white p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.noAttendanceCheck}
                      onChange={(e) => setField('noAttendanceCheck', e.target.checked)}
                      className="mt-0.5 accent-gray-900"
                    />
                    <div>
                      <div className="font-semibold text-gray-900">{t('No Attendance Check')}</div>
                      <div className="text-[10.5px] text-gray-500">
                        {t('Skip daily attendance for this worker (for consultants or fixed-salaried staff).')}
                      </div>
                    </div>
                  </label>
                </div>

                <Field label={t('Notes')}>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setField('notes', e.target.value)}
                    placeholder={t('Optional notes...')}
                    className={INPUT_CLASS}
                  />
                </Field>
              </>
            ) : null}

            {activeTab === 'statutory' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label={t('PAN No')}>
                    <input
                      type="text"
                      value={form.panNo}
                      onChange={(e) => setField('panNo', e.target.value.toUpperCase())}
                      placeholder="ABCDE1234F"
                      maxLength={10}
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('Aadhaar No')}>
                    <input
                      type="text"
                      value={form.aadhaarNo}
                      onChange={(e) => setField('aadhaarNo', e.target.value)}
                      placeholder="1234 5678 9012"
                      maxLength={14}
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('UAN No')}>
                    <input
                      type="text"
                      value={form.uanNo}
                      onChange={(e) => setField('uanNo', e.target.value)}
                      placeholder="101234567890"
                      maxLength={12}
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('PF No')}>
                    <input
                      type="text"
                      value={form.pfNo}
                      onChange={(e) => setField('pfNo', e.target.value.toUpperCase())}
                      placeholder={t('PF account number')}
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('ESIC No')}>
                    <input
                      type="text"
                      value={form.esicNo}
                      onChange={(e) => setField('esicNo', e.target.value.toUpperCase())}
                      placeholder={t('ESIC account number')}
                      className={MONO_INPUT_CLASS}
                    />
                  </Field>
                  <Field label={t('PF Joining Date')}>
                    <input
                      type="date"
                      value={form.pfJoiningDate}
                      onChange={(e) => setField('pfJoiningDate', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </Field>
                </div>

                <div className="pt-1">
                  <h4 className="font-bold text-gray-900 mb-2">{t('Bank Details')}</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label={t('Bank Name')}>
                      <input
                        type="text"
                        value={form.bankName}
                        onChange={(e) => setField('bankName', e.target.value)}
                        placeholder={t('Bank name')}
                        className={INPUT_CLASS}
                      />
                    </Field>
                    <Field label={t('Account Holder Name')}>
                      <input
                        type="text"
                        value={form.bankAccountHolder}
                        onChange={(e) => setField('bankAccountHolder', e.target.value)}
                        placeholder={t('Name as per bank account')}
                        className={INPUT_CLASS}
                      />
                    </Field>
                    <Field label={t('Account Number')}>
                      <input
                        type="text"
                        value={form.bankAccountNumber}
                        onChange={(e) => setField('bankAccountNumber', e.target.value)}
                        placeholder={t('Bank account number')}
                        className={MONO_INPUT_CLASS}
                      />
                    </Field>
                    <Field label={t('IFSC Code')}>
                      <input
                        type="text"
                        value={form.bankIfsc}
                        onChange={(e) =>
                          setField(
                            'bankIfsc',
                            e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 11)
                          )
                        }
                        placeholder="ABCD0123456"
                        maxLength={11}
                        autoCapitalize="characters"
                        spellCheck={false}
                        className={MONO_INPUT_CLASS}
                      />
                    </Field>
                    <Field label={t('Branch')}>
                      <input
                        type="text"
                        value={form.bankBranch}
                        onChange={(e) => setField('bankBranch', e.target.value)}
                        placeholder={t('Branch name')}
                        className={INPUT_CLASS}
                      />
                    </Field>
                  </div>
                </div>
              </>
            ) : null}

            {activeTab === 'deductions' ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-gray-200 bg-gray-50/60 p-3">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                      {t('Monthly Gross')}
                    </div>
                    <div className="font-mono text-sm font-bold text-gray-900 mt-0.5">
                      {formatCurrency(deductionPreview.monthlyGross)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                      {t('Total Deductions')}
                    </div>
                    <div className="font-mono text-sm font-bold text-rose-700 mt-0.5">
                      {formatCurrency(deductionPreview.totalDeductions)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                      {t('Net Monthly')}
                    </div>
                    <div className="font-mono text-sm font-bold text-emerald-700 mt-0.5">
                      {formatCurrency(deductionPreview.netMonthly)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                      {t('Shift Hours / Day')}
                    </div>
                    <div className="font-mono text-sm font-bold text-gray-900 mt-0.5">{shiftHours}</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <CheckboxRow
                    checked={form.ptEnabled}
                    onChange={(checked) => setField('ptEnabled', checked)}
                    title={t('Professional Tax (PT)')}
                    description={t('Fixed monthly professional tax deduction.')}
                  >
                    <Field label={t('PT Amount (₹ / month)')}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.ptAmount}
                        onChange={(e) => setField('ptAmount', e.target.value)}
                        className={MONO_INPUT_CLASS}
                      />
                    </Field>
                  </CheckboxRow>

                  <CheckboxRow
                    checked={form.pfEnabled}
                    onChange={(checked) => setField('pfEnabled', checked)}
                    title={t('Provident Fund (PF)')}
                    description={t('Percentage of gross wage, capped at the PF wage ceiling.')}
                  >
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={t('PF %')}>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={form.pfPercent}
                          onChange={(e) => setField('pfPercent', e.target.value)}
                          className={MONO_INPUT_CLASS}
                        />
                      </Field>
                      <Field label={t('PF Wage Ceiling (₹)')}>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={form.pfWageCeiling}
                          onChange={(e) => setField('pfWageCeiling', e.target.value)}
                          className={MONO_INPUT_CLASS}
                        />
                      </Field>
                    </div>
                  </CheckboxRow>

                  <CheckboxRow
                    checked={form.tdsEnabled}
                    onChange={(checked) => setField('tdsEnabled', checked)}
                    title={t('TDS')}
                    description={t('Tax deducted at source as a percentage of gross wage.')}
                  >
                    <Field label={t('TDS %')}>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={form.tdsPercent}
                        onChange={(e) => setField('tdsPercent', e.target.value)}
                        className={MONO_INPUT_CLASS}
                      />
                    </Field>
                  </CheckboxRow>

                  <CheckboxRow
                    checked={form.esicEnabled}
                    onChange={(checked) => setField('esicEnabled', checked)}
                    title={t('ESIC')}
                    description={t('Employee contribution, applied only when gross wage is within the ESIC ceiling.')}
                  >
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={t('ESIC %')}>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={form.esicPercent}
                          onChange={(e) => setField('esicPercent', e.target.value)}
                          className={MONO_INPUT_CLASS}
                        />
                      </Field>
                      <Field label={t('ESIC Wage Ceiling (₹)')}>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={form.esicWageCeiling}
                          onChange={(e) => setField('esicWageCeiling', e.target.value)}
                          className={MONO_INPUT_CLASS}
                        />
                      </Field>
                    </div>
                  </CheckboxRow>

                  <CheckboxRow
                    checked={form.loanEnabled}
                    onChange={(checked) => setField('loanEnabled', checked)}
                    title={t('Loan / Advance Recovery')}
                    description={t('Fixed monthly installment recovered from salary.')}
                  >
                    <Field label={t('Loan Installment (₹ / month)')}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.loanInstallment}
                        onChange={(e) => setField('loanInstallment', e.target.value)}
                        className={MONO_INPUT_CLASS}
                      />
                    </Field>
                  </CheckboxRow>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-[11px] text-blue-900 flex items-start gap-2">
                  <LuSparkles className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    {t('PT is a fixed amount. PF = {{pf}}% of gross (capped at ceiling). ESIC = {{esic}}% when gross is within the ceiling. TDS = {{tds}}% of gross. Loan = fixed installment.', {
                      pf: Number(form.pfPercent) || 0,
                      esic: Number(form.esicPercent) || 0,
                      tds: Number(form.tdsPercent) || 0
                    })}
                  </div>
                </div>
              </>
            ) : null}

            {activeTab === 'documents' ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-gray-900">{t('Employee Documents')}</h4>
                    <p className="text-[11px] text-gray-500">
                      {t('Attach Aadhaar, PAN, bank passbook/cheque or other supporting documents (image or PDF, up to 4 MB each).')}
                    </p>
                  </div>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-900 text-white text-[11px] font-semibold cursor-pointer shrink-0">
                    {docsBusy ? (
                      <LuLoaderCircle className="w-4 h-4 animate-spin" />
                    ) : (
                      <LuUpload className="w-4 h-4" />
                    )}
                    {t('Add Documents')}
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      multiple
                      className="hidden"
                      onChange={handleDocumentFiles}
                      disabled={docsBusy}
                    />
                  </label>
                </div>

                {documentsLoading && visibleExistingDocs.length === 0 && pendingDocs.length === 0 ? (
                  <div className="space-y-2">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={`doc-skeleton-${i}`}
                        className="flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-2.5"
                      >
                        <Skeleton className="w-8 h-8 rounded-lg shrink-0" />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <Skeleton className="h-3 w-32 rounded" />
                          <Skeleton className="h-2.5 w-20 rounded" />
                        </div>
                        <Skeleton className="w-7 h-7 rounded-md shrink-0" />
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="space-y-2">
                  {visibleExistingDocs.map((doc) => {
                    const docId = String(doc.id || doc._id);
                    return (
                      <div
                        key={docId}
                        className="flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-2.5"
                      >
                        <div className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                          <LuFileText className="w-4 h-4 text-gray-500" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-gray-900 truncate">
                            {doc.name || doc.fileName || t('Document')}
                          </div>
                          <div className="text-[10px] text-gray-500">
                            {doc.kind || 'OTHER'}
                            {doc.size ? ` • ${formatFileSize(doc.size)}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleViewDocument(doc)}
                          disabled={viewingDocId === docId}
                          className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer disabled:opacity-60"
                          title={t('View')}
                        >
                          {viewingDocId === docId ? (
                            <LuLoaderCircle className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <LuEye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveExistingDoc(doc)}
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title={t('Remove')}
                        >
                          <LuTrash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}

                  {pendingDocs.map((doc, index) => (
                    <div
                      key={`${doc.fileName}-${index}`}
                      className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 px-3 py-2.5"
                    >
                      <div className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center shrink-0">
                        <LuFileText className="w-4 h-4 text-emerald-700" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-gray-900 truncate">
                          {doc.name || doc.fileName}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[10px] font-semibold text-emerald-700">
                            {t('Pending upload')}
                          </span>
                          <select
                            value={doc.kind}
                            onChange={(e) =>
                              setPendingDocs((prev) =>
                                prev.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, kind: e.target.value } : item
                                )
                              )
                            }
                            className="text-[10px] border border-emerald-200 rounded-md px-1 py-0.5 bg-white"
                          >
                            <option value="AADHAAR">{t('Aadhaar')}</option>
                            <option value="PAN">{t('PAN')}</option>
                            <option value="BANK">{t('Bank')}</option>
                            <option value="OTHER">{t('Other')}</option>
                          </select>
                          <span className="text-[10px] text-gray-500">{formatFileSize(doc.size)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDocs((prev) => prev.filter((_, itemIndex) => itemIndex !== index))
                        }
                        className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title={t('Remove')}
                      >
                        <LuTrash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}

                  {!documentsLoading && visibleExistingDocs.length === 0 && pendingDocs.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50/60 px-4 py-8 text-center">
                      <LuFileText className="w-7 h-7 text-gray-300 mx-auto mb-2" />
                      <p className="text-[11px] font-semibold text-gray-600">{t('No documents attached yet')}</p>
                      <p className="text-[10.5px] text-gray-400 mt-0.5">
                        {t('Upload Aadhaar, PAN or bank documents to keep the employee file complete.')}
                      </p>
                    </div>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>

          <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/70 flex items-center justify-between gap-2 shrink-0">
            <p className="text-[10px] text-gray-400">
              {worker ? t('Editing existing worker profile') : t('New worker will be added to the payroll register')}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-gray-200 font-semibold text-gray-700 hover:bg-white cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={saving || photoBusy || docsBusy}
                className="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
              >
                {saving ? <LuLoaderCircle className="w-4 h-4 animate-spin" /> : null}
                {saving ? t('Saving...') : worker ? t('Update Worker') : t('Save Worker')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

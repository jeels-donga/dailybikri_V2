import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import type { FinancialAccount, RojgarWageType, RojgarWorker } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from '../context/LanguageContext';
import { useResponsive } from '../utils/responsive';
import { apiFetch, getApiBaseUrl } from '../services/api';
import { formatIndianCurrency, getTodayStr } from '../utils/formatters';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import { base64ToBytes } from '../utils/s3Upload';
import {
  ROJGAR_PAYMENT_MODES,
  computeRojgarDeductions,
  computeShiftHours,
  formatRojgarIsoDate,
} from '../utils/rojgarAutomation';
import {
  ExistingWorkerDocument,
  PendingWorkerDocument,
  formatFileSize,
  isImageDocument,
  pickAndUploadWorkerPhoto,
  pickWorkerDocuments,
} from '../utils/employeeDocuments';
import PaymentAccountSelector from './PaymentAccountSelector';
import {
  Badge,
  DatePickerField,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  SelectField,
  ThemedButton,
} from './UIPrimitives';

export type WorkerFormTab = 'personal' | 'employment' | 'statutory' | 'deductions' | 'documents';

export interface WorkerFormState {
  employeeCode: string;
  name: string;
  phone: string;
  gender: '' | 'MALE' | 'FEMALE' | 'OTHER';
  bloodGroup: string;
  birthDate: string;
  anniversaryDate: string;
  address: string;
  photoUrl: string;
  photoPreviewUrl: string;
  notes: string;

  roleTitle: string;
  department: string;
  isConsultant: boolean;
  joiningDate: string;
  status: 'ACTIVE' | 'INACTIVE';
  shiftName: string;
  shiftInTime: string;
  shiftOutTime: string;
  noAttendanceCheck: boolean;
  allowedLateMinutes: string;
  allowedEarlyMinutes: string;

  aadhaarNo: string;
  panNo: string;
  uanNo: string;
  pfNo: string;
  pfJoiningDate: string;
  esicNo: string;

  bankAccountHolder: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankBranch: string;
  salaryPaymentMode: string;
  salaryAccountId: string;

  wageType: RojgarWageType;
  wageRate: string;
  monthlyWorkingDays: string;
  openingBalance: string;

  pfEnabled: boolean;
  pfPercent: string;
  pfWageCeiling: string;
  esicEnabled: boolean;
  esicPercent: string;
  esicWageCeiling: string;
  ptEnabled: boolean;
  ptAmount: string;
  tdsEnabled: boolean;
  tdsPercent: string;
  loanEnabled: boolean;
  loanInstallment: string;
}

export interface WorkerFormSubmitData {
  payload: Record<string, unknown>;
  pendingDocuments: PendingWorkerDocument[];
  removedDocumentIds: string[];
}

export interface RojgarWorkerFormModalProps {
  visible: boolean;
  editingWorker: RojgarWorker | null;
  financialAccounts?: FinancialAccount[];
  initialDocuments?: ExistingWorkerDocument[];
  loadingDocuments?: boolean;
  saving?: boolean;
  onClose: () => void;
  onSave: (data: WorkerFormSubmitData) => Promise<void> | void;
  onPrintForm?: (draftWorker: Partial<RojgarWorker>, documents: ExistingWorkerDocument[]) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function resolveWorkerMediaUrl(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^(https?:|data:|file:|blob:|content:)/i.test(val)) return val;
  if (val.startsWith('/')) {
    const base = getApiBaseUrl().replace(/\/$/, '');
    return `${base}${val}`;
  }
  return val;
}

export function createInitialWorkerFormState(worker?: RojgarWorker | null): WorkerFormState {
  if (!worker) {
    return {
      employeeCode: '',
      name: '',
      phone: '',
      gender: '',
      bloodGroup: '',
      birthDate: '',
      anniversaryDate: '',
      address: '',
      photoUrl: '',
      photoPreviewUrl: '',
      notes: '',

      roleTitle: 'Helper',
      department: '',
      isConsultant: false,
      joiningDate: getTodayStr(),
      status: 'ACTIVE',
      shiftName: 'General',
      shiftInTime: '09:00',
      shiftOutTime: '18:00',
      noAttendanceCheck: false,
      allowedLateMinutes: '0',
      allowedEarlyMinutes: '0',

      aadhaarNo: '',
      panNo: '',
      uanNo: '',
      pfNo: '',
      pfJoiningDate: '',
      esicNo: '',

      bankAccountHolder: '',
      bankName: '',
      bankAccountNumber: '',
      bankIfsc: '',
      bankBranch: '',
      salaryPaymentMode: 'Cash',
      salaryAccountId: '',

      wageType: 'DAILY',
      wageRate: '',
      monthlyWorkingDays: '30',
      openingBalance: '',

      pfEnabled: false,
      pfPercent: '12',
      pfWageCeiling: '15000',
      esicEnabled: false,
      esicPercent: '0.75',
      esicWageCeiling: '21000',
      ptEnabled: false,
      ptAmount: '200',
      tdsEnabled: false,
      tdsPercent: '0',
      loanEnabled: false,
      loanInstallment: '0',
    };
  }

  return {
    employeeCode: String(worker.employeeCode || ''),
    name: String(worker.name || ''),
    phone: String(worker.phone || ''),
    gender: (worker.gender as WorkerFormState['gender']) || '',
    bloodGroup: String(worker.bloodGroup || ''),
    birthDate: worker.birthDate ? formatRojgarIsoDate(worker.birthDate) : '',
    anniversaryDate: worker.anniversaryDate ? formatRojgarIsoDate(worker.anniversaryDate) : '',
    address: String(worker.address || ''),
    photoUrl: String(worker.photoUrl || ''),
    photoPreviewUrl: resolveWorkerMediaUrl(worker.photoUrl),
    notes: String(worker.notes || ''),

    roleTitle: String(worker.roleTitle || 'Helper'),
    department: String(worker.department || ''),
    isConsultant: Boolean(worker.isConsultant),
    joiningDate: worker.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : getTodayStr(),
    status: worker.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    shiftName: String(worker.shiftName || 'General'),
    shiftInTime: String(worker.shiftInTime || '09:00'),
    shiftOutTime: String(worker.shiftOutTime || '18:00'),
    noAttendanceCheck: Boolean(worker.noAttendanceCheck),
    allowedLateMinutes: String(worker.allowedLateMinutes ?? 0),
    allowedEarlyMinutes: String(worker.allowedEarlyMinutes ?? 0),

    aadhaarNo: String(worker.aadhaarNo || ''),
    panNo: String(worker.panNo || ''),
    uanNo: String(worker.uanNo || ''),
    pfNo: String(worker.pfNo || ''),
    pfJoiningDate: worker.pfJoiningDate ? formatRojgarIsoDate(worker.pfJoiningDate) : '',
    esicNo: String(worker.esicNo || ''),

    bankAccountHolder: String(worker.bankAccountHolder || ''),
    bankName: String(worker.bankName || ''),
    bankAccountNumber: String(worker.bankAccountNumber || ''),
    bankIfsc: String(worker.bankIfsc || ''),
    bankBranch: String(worker.bankBranch || ''),
    salaryPaymentMode: String(worker.salaryPaymentMode || 'Cash'),
    salaryAccountId: String(worker.salaryAccountId || ''),

    wageType: worker.wageType || 'DAILY',
    wageRate: String(worker.wageRate ?? ''),
    monthlyWorkingDays: String(worker.monthlyWorkingDays ?? 30),
    openingBalance: String(worker.openingBalance ?? ''),

    pfEnabled: Boolean(worker.pfEnabled),
    pfPercent: String(worker.pfPercent ?? 12),
    pfWageCeiling: String(worker.pfWageCeiling ?? 15000),
    esicEnabled: Boolean(worker.esicEnabled),
    esicPercent: String(worker.esicPercent ?? 0.75),
    esicWageCeiling: String(worker.esicWageCeiling ?? 21000),
    ptEnabled: Boolean(worker.ptEnabled),
    ptAmount: String(worker.ptAmount ?? 200),
    tdsEnabled: Boolean(worker.tdsEnabled),
    tdsPercent: String(worker.tdsPercent ?? 0),
    loanEnabled: Boolean(worker.loanEnabled),
    loanInstallment: String(worker.loanInstallment ?? 0),
  };
}

function getWorkerInitials(name?: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'EMP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function RojgarWorkerFormModal({
  visible,
  editingWorker,
  financialAccounts = [],
  initialDocuments = [],
  loadingDocuments = false,
  saving = false,
  onClose,
  onSave,
  onPrintForm,
  onShowToast,
}: RojgarWorkerFormModalProps) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const r = useResponsive();
  const accent = tokens.palette.accent;
  const accentFg = tokens.palette.accentFg;

  const [activeTab, setActiveTab] = useState<WorkerFormTab>('personal');
  const [form, setForm] = useState<WorkerFormState>(() => createInitialWorkerFormState(editingWorker));
  const [existingDocs, setExistingDocs] = useState<ExistingWorkerDocument[]>(initialDocuments);
  const [pendingDocs, setPendingDocs] = useState<PendingWorkerDocument[]>([]);
  const [removedDocIds, setRemovedDocIds] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [openingDocId, setOpeningDocId] = useState('');
  const [previewImage, setPreviewImage] = useState<{ title: string; uri: string } | null>(null);
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setActiveTab('personal');
    setForm(createInitialWorkerFormState(editingWorker));
    setPendingDocs([]);
    setRemovedDocIds([]);
    setValidationError('');
  }, [visible, editingWorker]);

  useEffect(() => {
    if (!visible) return;
    setExistingDocs(Array.isArray(initialDocuments) ? initialDocuments : []);
  }, [visible, initialDocuments]);

  const updateField = <K extends keyof WorkerFormState>(key: K, value: WorkerFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (validationError) setValidationError('');
  };

  const workerId = String(editingWorker?.id || editingWorker?._id || '');

  const visibleExistingDocs = useMemo(
    () => existingDocs.filter((d) => !removedDocIds.includes(String(d.id))),
    [existingDocs, removedDocIds]
  );

  const totalDocsCount = visibleExistingDocs.length + pendingDocs.length;

  const shiftHours = useMemo(
    () => computeShiftHours(form.shiftInTime, form.shiftOutTime, 0),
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
        loanInstallment: Number(form.loanInstallment) || 0,
      }),
    [form, shiftHours]
  );

  const documentKindOptions = useMemo(
    () => [
      { value: 'AADHAAR', label: t('Aadhaar Card'), raw: true },
      { value: 'PAN', label: t('PAN Card'), raw: true },
      { value: 'BANK_PASSBOOK', label: t('Bank Passbook / Cancelled Cheque'), raw: true },
      { value: 'PHOTO_ID', label: t('Photo ID'), raw: true },
      { value: 'JOINING_FORM', label: t('Signed Joining Form'), raw: true },
      { value: 'OTHER', label: t('Other Document'), raw: true },
    ],
    [t]
  );

  const handlePickPhoto = async (source: 'camera' | 'library') => {
    setUploadingPhoto(true);
    try {
      const res = await pickAndUploadWorkerPhoto(source, workerId);
      if (res.canceled) return;
      if (res.error) {
        onShowToast('error', res.error);
        return;
      }
      if (res.photoUrl) {
        setForm((prev) => ({
          ...prev,
          photoUrl: res.photoUrl || '',
          photoPreviewUrl: resolveWorkerMediaUrl(res.previewUrl || res.photoUrl),
        }));
        onShowToast('success', t('Worker photo updated.'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Could not upload photo.'));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handlePickDocs = async () => {
    try {
      const result = await pickWorkerDocuments();
      if (result.canceled) return;
      if (result.errors.length > 0) {
        onShowToast('error', result.errors[0]);
      }
      if (result.docs.length > 0) {
        setPendingDocs((prev) => [...prev, ...result.docs]);
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Could not pick document.'));
    }
  };

  const handleViewExistingDoc = async (doc: ExistingWorkerDocument) => {
    setOpeningDocId(String(doc.id));
    try {
      let fullDoc = doc;
      if (!doc.url && !doc.dataUrl && workerId) {
        const { res, data } = await apiFetch<{
          success?: boolean;
          document?: ExistingWorkerDocument;
          message?: string;
        }>(`/api/rojgar/workers/${workerId}/documents/${doc.id}`);
        if (!res.ok || !data?.document) {
          throw new Error(data?.message || t('Could not load document.'));
        }
        fullDoc = data.document;
        setExistingDocs((prev) => prev.map((d) => (d.id === doc.id ? fullDoc : d)));
      }

      const rawUri = fullDoc.url ? resolveWorkerMediaUrl(fullDoc.url) : fullDoc.dataUrl || '';
      if (!rawUri) {
        throw new Error(t('Document file is unavailable.'));
      }

      if (isImageDocument(fullDoc)) {
        setPreviewImage({
          title: fullDoc.name || fullDoc.fileName || t('Document'),
          uri: rawUri,
        });
        return;
      }

      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') {
          window.open(rawUri, '_blank', 'noopener,noreferrer');
        }
        return;
      }

      const safeFileName = (fullDoc.fileName || 'worker-document.pdf').replace(
        /[^a-zA-Z0-9._-]/g,
        '_'
      );
      const target = new File(Paths.cache, `${Date.now()}-${safeFileName}`);
      if (fullDoc.url) {
        await File.downloadFileAsync(resolveWorkerMediaUrl(fullDoc.url), target, {
          idempotent: true,
        });
      } else if (fullDoc.dataUrl) {
        const base64Part = fullDoc.dataUrl.includes(',')
          ? fullDoc.dataUrl.split(',')[1]
          : fullDoc.dataUrl;
        target.write(base64ToBytes(base64Part));
      }

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(target.uri, {
          mimeType: fullDoc.mimeType || 'application/pdf',
          dialogTitle: fullDoc.name || fullDoc.fileName || t('Document'),
        });
      } else {
        onShowToast('info', t('Document downloaded to cache.'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Could not open document.'));
    } finally {
      setOpeningDocId('');
    }
  };

  const handleViewPendingDoc = async (doc: PendingWorkerDocument) => {
    const uri = doc.uri || doc.dataUrl || '';
    if (!uri) {
      onShowToast('info', t('Save profile first to open this document.'));
      return;
    }
    if (isImageDocument(doc)) {
      setPreviewImage({ title: doc.name || doc.fileName, uri });
      return;
    }
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') window.open(uri, '_blank', 'noopener,noreferrer');
      return;
    }
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, {
        mimeType: doc.mimeType || 'application/pdf',
        dialogTitle: doc.name || doc.fileName,
      });
    }
  };

  const buildPayloadObject = (): Record<string, unknown> => {
    const resolvedAccount = resolveSelectedAccountPayload(
      financialAccounts,
      form.salaryPaymentMode || 'Cash',
      form.salaryAccountId || ''
    );
    return {
      employeeCode: form.employeeCode.trim().toUpperCase(),
      name: form.name.trim(),
      phone: form.phone.trim(),
      gender: form.gender,
      bloodGroup: form.bloodGroup.trim(),
      birthDate: form.birthDate.trim() || null,
      anniversaryDate: form.anniversaryDate.trim() || null,
      address: form.address.trim(),
      photoUrl: form.photoUrl,
      notes: form.notes.trim(),

      roleTitle: form.roleTitle.trim() || 'Helper',
      department: form.department.trim(),
      isConsultant: Boolean(form.isConsultant),
      joiningDate: form.joiningDate || getTodayStr(),
      status: form.status,
      shiftName: form.shiftName.trim() || 'General',
      shiftInTime: form.shiftInTime.trim() || '09:00',
      shiftOutTime: form.shiftOutTime.trim() || '18:00',
      noAttendanceCheck: Boolean(form.noAttendanceCheck),
      allowedLateMinutes: Math.max(0, Math.min(240, Number(form.allowedLateMinutes) || 0)),
      allowedEarlyMinutes: Math.max(0, Math.min(240, Number(form.allowedEarlyMinutes) || 0)),

      aadhaarNo: form.aadhaarNo.replace(/\s+/g, ''),
      panNo: form.panNo.trim().toUpperCase(),
      uanNo: form.uanNo.trim(),
      pfNo: form.pfNo.trim(),
      pfJoiningDate: form.pfJoiningDate.trim() || null,
      esicNo: form.esicNo.trim(),

      bankAccountHolder: form.bankAccountHolder.trim(),
      bankName: form.bankName.trim(),
      bankAccountNumber: form.bankAccountNumber.trim(),
      bankIfsc: form.bankIfsc.trim().toUpperCase(),
      bankBranch: form.bankBranch.trim(),
      salaryPaymentMode: form.salaryPaymentMode || 'Cash',
      salaryAccountId: resolvedAccount.paymentAccountId || form.salaryAccountId || '',
      salaryAccountName: resolvedAccount.paymentAccountName || '',

      wageType: form.wageType,
      wageRate: Number(form.wageRate) || 0,
      monthlyWorkingDays: Math.min(31, Math.max(1, Number(form.monthlyWorkingDays) || 30)),
      openingBalance: Number(form.openingBalance) || 0,

      pfEnabled: Boolean(form.pfEnabled),
      pfPercent: Math.max(0, Math.min(100, Number(form.pfPercent) || 0)),
      pfWageCeiling: Math.max(0, Number(form.pfWageCeiling) || 0),
      esicEnabled: Boolean(form.esicEnabled),
      esicPercent: Math.max(0, Math.min(100, Number(form.esicPercent) || 0)),
      esicWageCeiling: Math.max(0, Number(form.esicWageCeiling) || 0),
      ptEnabled: Boolean(form.ptEnabled),
      ptAmount: Math.max(0, Number(form.ptAmount) || 0),
      tdsEnabled: Boolean(form.tdsEnabled),
      tdsPercent: Math.max(0, Math.min(100, Number(form.tdsPercent) || 0)),
      loanEnabled: Boolean(form.loanEnabled),
      loanInstallment: Math.max(0, Number(form.loanInstallment) || 0),
    };
  };

  const handleSubmit = async () => {
    const cleanName = form.name.trim();
    if (!cleanName) {
      setActiveTab('personal');
      setValidationError(t('Worker name is required.'));
      onShowToast('error', t('Worker name is required.'));
      return;
    }

    const rate = Number(form.wageRate);
    if (!Number.isFinite(rate) || rate <= 0) {
      setActiveTab('deductions');
      setValidationError(t('Please enter a valid wage rate.'));
      onShowToast('error', t('Please enter a valid wage rate.'));
      return;
    }

    const cleanAadhaar = form.aadhaarNo.replace(/\s+/g, '');
    if (cleanAadhaar && !/^\d{12}$/.test(cleanAadhaar)) {
      setActiveTab('statutory');
      setValidationError(t('Aadhaar number must be 12 digits.'));
      onShowToast('error', t('Aadhaar number must be 12 digits.'));
      return;
    }

    const cleanPan = form.panNo.trim().toUpperCase();
    if (cleanPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
      setActiveTab('statutory');
      setValidationError(t('PAN must be 10 characters (e.g. ABCDE1234F).'));
      onShowToast('error', t('PAN must be 10 characters (e.g. ABCDE1234F).'));
      return;
    }

    const cleanIfsc = form.bankIfsc.trim().toUpperCase();
    if (cleanIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      setActiveTab('statutory');
      setValidationError(t('IFSC code must be 11 characters (e.g. HDFC0001234).'));
      onShowToast('error', t('IFSC code must be 11 characters (e.g. HDFC0001234).'));
      return;
    }

    await onSave({
      payload: buildPayloadObject(),
      pendingDocuments: pendingDocs,
      removedDocumentIds: removedDocIds,
    });
  };

  const tabs: Array<{ id: WorkerFormTab; label: string }> = [
    { id: 'personal', label: t('Personal') },
    { id: 'employment', label: t('Employment & Shift') },
    { id: 'statutory', label: t('Statutory & Bank') },
    { id: 'deductions', label: t('Salary & Deductions') },
    {
      id: 'documents',
      label: totalDocsCount > 0 ? `${t('Documents')} (${totalDocsCount})` : t('Documents'),
    },
  ];

  const renderSectionTitle = (title: string) => (
    <Text style={[styles.sectionTitle, { color: tokens.text }]}>{title}</Text>
  );

  const renderToggleCard = (
    title: string,
    subtitle: string,
    value: boolean,
    onChange: (next: boolean) => void,
    children?: React.ReactNode
  ) => (
    <View
      style={[
        styles.toggleBox,
        {
          borderColor: value ? accent + '55' : tokens.border,
          backgroundColor: value ? accent + '08' : tokens.cardSecondary,
        },
      ]}
    >
      <View style={styles.rowBetween}>
        <View style={{ flex: 1, paddingRight: 10 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.text }}>{title}</Text>
          <Text style={{ fontSize: 11, color: tokens.textMuted, marginTop: 2 }}>{subtitle}</Text>
        </View>
        <Switch value={value} onValueChange={onChange} />
      </View>
      {value && children ? <View style={{ marginTop: 10, gap: 8 }}>{children}</View> : null}
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardModalOverlay style={styles.modalOverlay}>
        <View
          style={[
            styles.modalCard,
            r.modalCardStyle(true),
            { backgroundColor: tokens.card, borderColor: tokens.border },
          ]}
        >
          <ModalHeader
            title={editingWorker ? t('Edit Employee Profile') : t('Add Employee')}
            onClose={onClose}
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[
              styles.tabBar,
              { borderBottomColor: tokens.border, backgroundColor: tokens.cardSecondary },
            ]}
            contentContainerStyle={styles.tabBarContent}
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  onPress={() => setActiveTab(tab.id)}
                  style={[
                    styles.tabPill,
                    {
                      backgroundColor: active ? accent : tokens.card,
                      borderColor: active ? accent : tokens.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: active ? accentFg : tokens.textSecondary,
                    }}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {validationError ? (
            <View
              style={[
                styles.errorBanner,
                { backgroundColor: tokens.roseText + '18', borderColor: tokens.roseText + '50' },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.roseText }}>
                {validationError}
              </Text>
            </View>
          ) : null}

          <KeyboardAwareScrollView
            contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 20 }}
            keyboardShouldPersistTaps="handled"
          >
            {activeTab === 'personal' ? (
              <View style={{ gap: 10 }}>
                <View
                  style={[
                    styles.photoCard,
                    { borderColor: tokens.border, backgroundColor: tokens.cardSecondary },
                  ]}
                >
                  <View
                    style={[
                      styles.photoFrame,
                      { borderColor: tokens.border, backgroundColor: tokens.card },
                    ]}
                  >
                    {uploadingPhoto ? (
                      <ActivityIndicator size="small" color={accent} />
                    ) : form.photoPreviewUrl ? (
                      <Image
                        source={{ uri: form.photoPreviewUrl }}
                        style={styles.photoImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <Text style={{ fontSize: 18, fontWeight: '800', color: tokens.textMuted }}>
                        {getWorkerInitials(form.name)}
                      </Text>
                    )}
                  </View>

                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                      {t('Passport Photo (35x45mm)')}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                      {t('Used on employee card and printable joining form.')}
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      <TouchableOpacity
                        disabled={uploadingPhoto}
                        onPress={() => handlePickPhoto('camera')}
                        style={[
                          styles.smallActionBtn,
                          { borderColor: accent, backgroundColor: accent + '14' },
                        ]}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: accent }}>
                          {t('Camera')}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={uploadingPhoto}
                        onPress={() => handlePickPhoto('library')}
                        style={[
                          styles.smallActionBtn,
                          { borderColor: tokens.border, backgroundColor: tokens.card },
                        ]}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.text }}>
                          {t('Gallery')}
                        </Text>
                      </TouchableOpacity>
                      {form.photoUrl ? (
                        <TouchableOpacity
                          disabled={uploadingPhoto}
                          onPress={() =>
                            setForm((prev) => ({ ...prev, photoUrl: '', photoPreviewUrl: '' }))
                          }
                          style={[
                            styles.smallActionBtn,
                            {
                              borderColor: tokens.roseText + '60',
                              backgroundColor: tokens.roseText + '12',
                            },
                          ]}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.roseText }}>
                            {t('Remove')}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                </View>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Employee Code"
                      placeholder="Auto (e.g. EMP-001)"
                      value={form.employeeCode}
                      onChangeText={(v) => updateField('employeeCode', v)}
                    />
                  </View>
                  <View style={{ flex: 1.4 }}>
                    <LabeledInput
                      label="Full Name"
                      required
                      value={form.name}
                      onChangeText={(v) => updateField('name', v)}
                    />
                  </View>
                </View>

                <LabeledInput
                  label="Mobile Phone"
                  keyboardType="phone-pad"
                  value={form.phone}
                  onChangeText={(v) => updateField('phone', v)}
                />

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <DatePickerField
                      label="Date of Birth"
                      value={form.birthDate}
                      onChange={(d) => updateField('birthDate', d)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <DatePickerField
                      label="Anniversary Date"
                      value={form.anniversaryDate}
                      onChange={(d) => updateField('anniversaryDate', d)}
                    />
                  </View>
                </View>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <SelectField
                      label="Gender"
                      value={form.gender}
                      onChange={(v) => updateField('gender', v as WorkerFormState['gender'])}
                      placeholder={t('Select')}
                      options={[
                        { value: 'MALE', label: t('Male'), raw: true },
                        { value: 'FEMALE', label: t('Female'), raw: true },
                        { value: 'OTHER', label: t('Other'), raw: true },
                      ]}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <SelectField
                      label="Blood Group"
                      value={form.bloodGroup}
                      onChange={(v) => updateField('bloodGroup', v)}
                      placeholder={t('Select')}
                      options={['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => ({
                        value: bg,
                        label: bg,
                        raw: true,
                      }))}
                    />
                  </View>
                </View>

                <LabeledInput
                  label="Address"
                  multiline
                  value={form.address}
                  onChangeText={(v) => updateField('address', v)}
                />

                <LabeledInput
                  label="Notes"
                  multiline
                  value={form.notes}
                  onChangeText={(v) => updateField('notes', v)}
                />
              </View>
            ) : null}

            {activeTab === 'employment' ? (
              <View style={{ gap: 10 }}>
                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Role / Title"
                      value={form.roleTitle}
                      onChangeText={(v) => updateField('roleTitle', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Department"
                      placeholder="Sales / Service"
                      value={form.department}
                      onChangeText={(v) => updateField('department', v)}
                    />
                  </View>
                </View>

                <DatePickerField
                  label="Joining Date"
                  value={form.joiningDate}
                  onChange={(d) => updateField('joiningDate', d || getTodayStr())}
                />

                <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
                  {t('Status')}
                </Text>
                <HorizontalChips
                  options={[
                    { id: 'ACTIVE', label: 'Active' },
                    { id: 'INACTIVE', label: 'Inactive' },
                  ]}
                  selected={form.status}
                  onSelect={(id) => updateField('status', id as 'ACTIVE' | 'INACTIVE')}
                />

                {renderToggleCard(
                  t('Consultant / Freelancer'),
                  t('Mark this worker as a consultant or contractor.'),
                  form.isConsultant,
                  (val) => updateField('isConsultant', val)
                )}

                {renderSectionTitle(t('Shift & Weekly Off'))}

                <LabeledInput
                  label="Shift Name"
                  placeholder="General"
                  value={form.shiftName}
                  onChangeText={(v) => updateField('shiftName', v)}
                />

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Shift In (HH:MM)"
                      placeholder="09:00"
                      value={form.shiftInTime}
                      onChangeText={(v) => updateField('shiftInTime', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Shift Out (HH:MM)"
                      placeholder="18:00"
                      value={form.shiftOutTime}
                      onChangeText={(v) => updateField('shiftOutTime', v)}
                    />
                  </View>
                </View>

                <View
                  style={[
                    styles.infoBox,
                    { borderColor: accent + '40', backgroundColor: accent + '10' },
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: accent }}>
                    {t('Scheduled Shift Duration')}: {shiftHours} {t('hrs/day')}
                  </Text>
                </View>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Allowed Late (min)"
                      keyboardType="numeric"
                      value={form.allowedLateMinutes}
                      onChangeText={(v) => updateField('allowedLateMinutes', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Allowed Early Out (min)"
                      keyboardType="numeric"
                      value={form.allowedEarlyMinutes}
                      onChangeText={(v) => updateField('allowedEarlyMinutes', v)}
                    />
                  </View>
                </View>

                {renderToggleCard(
                  t('Exempt from Daily Attendance'),
                  t('Skip daily attendance prompts and bulk marking for this staff member.'),
                  form.noAttendanceCheck,
                  (val) => updateField('noAttendanceCheck', val)
                )}
              </View>
            ) : null}

            {activeTab === 'statutory' ? (
              <View style={{ gap: 10 }}>
                {renderSectionTitle(t('Statutory Identifiers'))}

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Aadhaar Number"
                      placeholder="12-digit UID"
                      keyboardType="numeric"
                      maxLength={14}
                      value={form.aadhaarNo}
                      onChangeText={(v) => updateField('aadhaarNo', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="PAN Number"
                      placeholder="ABCDE1234F"
                      autoCapitalize="characters"
                      maxLength={10}
                      value={form.panNo}
                      onChangeText={(v) => updateField('panNo', v.toUpperCase())}
                    />
                  </View>
                </View>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="UAN Number"
                      value={form.uanNo}
                      onChangeText={(v) => updateField('uanNo', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="PF Number"
                      value={form.pfNo}
                      onChangeText={(v) => updateField('pfNo', v)}
                    />
                  </View>
                </View>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="ESIC Number"
                      value={form.esicNo}
                      onChangeText={(v) => updateField('esicNo', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <DatePickerField
                      label="PF Joining Date"
                      value={form.pfJoiningDate}
                      onChange={(d) => updateField('pfJoiningDate', d)}
                    />
                  </View>
                </View>

                {renderSectionTitle(t('Bank & Salary Payment'))}

                <LabeledInput
                  label="Bank Account Holder"
                  placeholder={form.name || t('Account holder name')}
                  value={form.bankAccountHolder}
                  onChangeText={(v) => updateField('bankAccountHolder', v)}
                />

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Bank Name"
                      value={form.bankName}
                      onChangeText={(v) => updateField('bankName', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="IFSC Code"
                      placeholder="HDFC0001234"
                      autoCapitalize="characters"
                      maxLength={11}
                      value={form.bankIfsc}
                      onChangeText={(v) => updateField('bankIfsc', v.toUpperCase())}
                    />
                  </View>
                </View>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1.2 }}>
                    <LabeledInput
                      label="Account Number"
                      keyboardType="numeric"
                      value={form.bankAccountNumber}
                      onChangeText={(v) => updateField('bankAccountNumber', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Branch"
                      value={form.bankBranch}
                      onChangeText={(v) => updateField('bankBranch', v)}
                    />
                  </View>
                </View>

                <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
                  {t('Salary Payment Mode')}
                </Text>
                <HorizontalChips
                  options={ROJGAR_PAYMENT_MODES.map((m) => ({ id: m, label: m }))}
                  selected={form.salaryPaymentMode}
                  onSelect={(mode) => updateField('salaryPaymentMode', mode)}
                />

                <PaymentAccountSelector
                  financialAccounts={financialAccounts}
                  paymentMode={form.salaryPaymentMode}
                  accountId={form.salaryAccountId}
                  onChangeAccountId={(id) => updateField('salaryAccountId', id)}
                />
              </View>
            ) : null}

            {activeTab === 'deductions' ? (
              <View style={{ gap: 10 }}>
                <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
                  {t('Wage Type')}
                </Text>
                <HorizontalChips
                  options={[
                    { id: 'DAILY', label: 'Daily' },
                    { id: 'MONTHLY', label: 'Monthly' },
                    { id: 'HOURLY', label: 'Hourly' },
                  ]}
                  selected={form.wageType}
                  onSelect={(id) => updateField('wageType', id as RojgarWageType)}
                />

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Wage Rate (₹)"
                      required
                      keyboardType="numeric"
                      value={form.wageRate}
                      onChangeText={(v) => updateField('wageRate', v)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label="Working Days / Month"
                      keyboardType="numeric"
                      value={form.monthlyWorkingDays}
                      onChangeText={(v) => updateField('monthlyWorkingDays', v)}
                    />
                  </View>
                </View>

                <LabeledInput
                  label="Opening Balance (₹)"
                  keyboardType="numeric"
                  value={form.openingBalance}
                  onChangeText={(v) => updateField('openingBalance', v)}
                />

                {renderSectionTitle(t('Monthly Salary Deductions'))}

                {renderToggleCard(
                  t('Provident Fund (PF)'),
                  t('Deduct monthly EPF percentage up to wage ceiling.'),
                  form.pfEnabled,
                  (v) => updateField('pfEnabled', v),
                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1 }}>
                      <LabeledInput
                        label="PF %"
                        keyboardType="numeric"
                        value={form.pfPercent}
                        onChangeText={(v) => updateField('pfPercent', v)}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <LabeledInput
                        label="Wage Ceiling (₹)"
                        keyboardType="numeric"
                        value={form.pfWageCeiling}
                        onChangeText={(v) => updateField('pfWageCeiling', v)}
                      />
                    </View>
                  </View>
                )}

                {renderToggleCard(
                  t('ESIC'),
                  t('Applied automatically when monthly gross stays within wage ceiling.'),
                  form.esicEnabled,
                  (v) => updateField('esicEnabled', v),
                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1 }}>
                      <LabeledInput
                        label="ESIC %"
                        keyboardType="numeric"
                        value={form.esicPercent}
                        onChangeText={(v) => updateField('esicPercent', v)}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <LabeledInput
                        label="Wage Ceiling (₹)"
                        keyboardType="numeric"
                        value={form.esicWageCeiling}
                        onChangeText={(v) => updateField('esicWageCeiling', v)}
                      />
                    </View>
                  </View>
                )}

                {renderToggleCard(
                  t('Professional Tax (PT)'),
                  t('Fixed monthly Professional Tax deduction.'),
                  form.ptEnabled,
                  (v) => updateField('ptEnabled', v),
                  <LabeledInput
                    label="Monthly PT Amount (₹)"
                    keyboardType="numeric"
                    value={form.ptAmount}
                    onChangeText={(v) => updateField('ptAmount', v)}
                  />
                )}

                {renderToggleCard(
                  t('TDS'),
                  t('Monthly Income Tax deduction percentage.'),
                  form.tdsEnabled,
                  (v) => updateField('tdsEnabled', v),
                  <LabeledInput
                    label="TDS %"
                    keyboardType="numeric"
                    value={form.tdsPercent}
                    onChangeText={(v) => updateField('tdsPercent', v)}
                  />
                )}

                {renderToggleCard(
                  t('Loan / EMI Installment'),
                  t('Fixed monthly deduction for staff loan recovery.'),
                  form.loanEnabled,
                  (v) => updateField('loanEnabled', v),
                  <LabeledInput
                    label="Monthly Installment (₹)"
                    keyboardType="numeric"
                    value={form.loanInstallment}
                    onChangeText={(v) => updateField('loanInstallment', v)}
                  />
                )}

                <View
                  style={[
                    styles.previewCard,
                    {
                      borderColor: tokens.emeraldText + '45',
                      backgroundColor: tokens.emeraldText + '10',
                    },
                  ]}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: tokens.emeraldText }}>
                    {t('Estimated Monthly Salary Summary')}
                  </Text>
                  <View style={[styles.rowBetween, { marginTop: 6 }]}>
                    <Text style={{ fontSize: 12, color: tokens.textSecondary }}>
                      {t('Estimated Gross')}
                    </Text>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                      ₹{formatIndianCurrency(deductionPreview.monthlyGross)}
                    </Text>
                  </View>
                  <View style={[styles.rowBetween, { marginTop: 4 }]}>
                    <Text style={{ fontSize: 12, color: tokens.textSecondary }}>
                      {t('Total Monthly Deductions')}
                    </Text>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.roseText }}>
                      -₹{formatIndianCurrency(deductionPreview.totalDeductions)}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.rowBetween,
                      {
                        marginTop: 6,
                        paddingTop: 6,
                        borderTopWidth: 1,
                        borderTopColor: tokens.emeraldText + '35',
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                      {t('Est. Net Take-Home')}
                    </Text>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.emeraldText }}>
                      ₹{formatIndianCurrency(deductionPreview.netMonthly)}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}

            {activeTab === 'documents' ? (
              <View style={{ gap: 10 }}>
                <View
                  style={[
                    styles.infoBox,
                    { borderColor: tokens.border, backgroundColor: tokens.cardSecondary },
                  ]}
                >
                  <Text style={{ fontSize: 11.5, color: tokens.textSecondary }}>
                    {t('Attach Aadhaar, PAN, bank passbook, or signed joining form (PDF or images up to 4 MB each). Files are stored securely when you save.')}
                  </Text>
                </View>

                <ThemedButton
                  title="+ Upload Document(s)"
                  variant="primary"
                  onPress={handlePickDocs}
                />

                {loadingDocuments ? (
                  <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                    <ActivityIndicator size="small" color={accent} />
                  </View>
                ) : null}

                {visibleExistingDocs.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    {renderSectionTitle(t('Saved Documents'))}
                    {visibleExistingDocs.map((doc) => (
                      <View
                        key={doc.id}
                        style={[
                          styles.docCard,
                          { borderColor: tokens.border, backgroundColor: tokens.cardSecondary },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 6,
                              flexWrap: 'wrap',
                            }}
                          >
                            <Badge label={doc.kind || 'OTHER'} tone="blue" />
                            <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.text }}>
                              {doc.name || doc.fileName}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 11, color: tokens.textMuted, marginTop: 3 }}>
                            {doc.fileName} &bull; {formatFileSize(doc.size)}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                          <TouchableOpacity
                            disabled={openingDocId === String(doc.id)}
                            onPress={() => handleViewExistingDoc(doc)}
                            style={[
                              styles.smallActionBtn,
                              { borderColor: accent, backgroundColor: accent + '12' },
                            ]}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: accent }}>
                              {openingDocId === String(doc.id) ? '...' : t('View')}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() =>
                              setRemovedDocIds((prev) => [...prev, String(doc.id)])
                            }
                            style={[
                              styles.smallActionBtn,
                              {
                                borderColor: tokens.roseText + '55',
                                backgroundColor: tokens.roseText + '12',
                              },
                            ]}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.roseText }}>
                              {t('Delete')}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}

                {removedDocIds.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => setRemovedDocIds([])}
                    style={[
                      styles.infoBox,
                      {
                        borderColor: tokens.amberText + '50',
                        backgroundColor: tokens.amberText + '12',
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.amberText }}>
                      {t('{{count}} document(s) marked for deletion on save. Tap here to undo.', {
                        count: removedDocIds.length,
                      })}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {pendingDocs.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    {renderSectionTitle(t('Pending Upload Queue'))}
                    {pendingDocs.map((doc) => (
                      <View
                        key={doc.tempId}
                        style={[
                          styles.docCard,
                          {
                            borderColor: tokens.emeraldText + '45',
                            backgroundColor: tokens.emeraldText + '08',
                            flexDirection: 'column',
                            alignItems: 'stretch',
                            gap: 8,
                          },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <Badge label={t('Ready to Upload')} tone="emerald" />
                          <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                            {formatFileSize(doc.size)}
                          </Text>
                        </View>
                        <SelectField
                          label="Document Type"
                          value={doc.kind}
                          onChange={(val) =>
                            setPendingDocs((prev) =>
                              prev.map((p) => (p.tempId === doc.tempId ? { ...p, kind: val } : p))
                            )
                          }
                          options={documentKindOptions}
                          allowClear={false}
                        />
                        <LabeledInput
                          label="Document Title"
                          value={doc.name}
                          onChangeText={(val) =>
                            setPendingDocs((prev) =>
                              prev.map((p) => (p.tempId === doc.tempId ? { ...p, name: val } : p))
                            )
                          }
                        />
                        <View style={styles.rowBetween}>
                          <Text
                            numberOfLines={1}
                            style={{
                              flex: 1,
                              fontSize: 11,
                              color: tokens.textSecondary,
                              paddingRight: 8,
                            }}
                          >
                            {doc.fileName}
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            <TouchableOpacity
                              onPress={() => handleViewPendingDoc(doc)}
                              style={[
                                styles.smallActionBtn,
                                { borderColor: tokens.border, backgroundColor: tokens.card },
                              ]}
                            >
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.text }}>
                                {t('Preview')}
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() =>
                                setPendingDocs((prev) =>
                                  prev.filter((p) => p.tempId !== doc.tempId)
                                )
                              }
                              style={[
                                styles.smallActionBtn,
                                {
                                  borderColor: tokens.roseText + '55',
                                  backgroundColor: tokens.roseText + '12',
                                },
                              ]}
                            >
                              <Text
                                style={{ fontSize: 11.5, fontWeight: '700', color: tokens.roseText }}
                              >
                                {t('Remove')}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}

                {visibleExistingDocs.length === 0 && pendingDocs.length === 0 && !loadingDocuments ? (
                  <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                    <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                      {t('No documents attached yet.')}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </KeyboardAwareScrollView>

          <View
            style={[
              styles.footerBar,
              { borderTopColor: tokens.border, backgroundColor: tokens.cardSecondary },
            ]}
          >
            {onPrintForm && editingWorker ? (
              <ThemedButton
                title="Form PDF"
                variant="secondary"
                onPress={() =>
                  onPrintForm(buildPayloadObject() as Partial<RojgarWorker>, visibleExistingDocs)
                }
              />
            ) : null}
            <View style={{ flex: 1 }}>
              <ThemedButton
                title={editingWorker ? 'Update Employee' : 'Add Employee'}
                variant="primary"
                loading={saving}
                onPress={handleSubmit}
              />
            </View>
          </View>
        </View>
      </KeyboardModalOverlay>

      <Modal
        visible={Boolean(previewImage)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
      >
        <View style={styles.previewBackdrop}>
          <View style={styles.previewHeader}>
            <Text
              numberOfLines={1}
              style={{ flex: 1, color: '#ffffff', fontSize: 14, fontWeight: '700' }}
            >
              {previewImage?.title}
            </Text>
            <TouchableOpacity onPress={() => setPreviewImage(null)} style={styles.previewCloseBtn}>
              <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>
                {t('Close')}
              </Text>
            </TouchableOpacity>
          </View>
          {previewImage?.uri ? (
            <Image
              source={{ uri: previewImage.uri }}
              style={{ flex: 1, width: '100%' }}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 12,
  },
  modalCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '94%',
  },
  tabBar: {
    borderBottomWidth: 1,
    maxHeight: 50,
  },
  tabBarContent: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    alignItems: 'center',
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  errorBanner: {
    marginHorizontal: 14,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  photoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  photoFrame: {
    width: 68,
    height: 86,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  smallActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toggleBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  infoBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 9,
  },
  previewCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  docCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    padding: 16,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  },
  previewCloseBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
});

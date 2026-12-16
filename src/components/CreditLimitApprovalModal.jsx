import React, { useState, useEffect } from 'react';
import { LuShieldAlert, LuX, LuCheck, LuLock, LuLoaderCircle, LuUserCheck } from 'react-icons/lu';
import { STAFF_MANAGER_ROLES } from '../utils/roles';
import { useTranslation } from '../context/LanguageContext';
import { apiClient, getApiData } from '../utils/apiClient';

const formatINR = (val) =>
  Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export default function CreditLimitApprovalModal({
  isOpen,
  evaluation,
  userRole,
  token,
  onClose,
  onApproved
}) {
  const { t } = useTranslation();
  const isAdminSession = STAFF_MANAGER_ROLES.includes(userRole);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [usePasswordMode, setUsePasswordMode] = useState(!isAdminSession);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setIdentifier('');
      setPassword('');
      setErrorMsg('');
      setSubmitting(false);
      setUsePasswordMode(!STAFF_MANAGER_ROLES.includes(userRole));
    }
  }, [isOpen, userRole]);

  if (!isOpen || !evaluation) return null;

  const handleConfirmDirect = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      await onApproved?.({ adminCreditOverride: true });
    } catch (err) {
      setErrorMsg(err?.message || t('Could not complete override confirmation.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyCredentials = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!identifier.trim() || !password) {
      setErrorMsg(t('Enter Store Admin username/phone/email and password.'));
      return;
    }

    setSubmitting(true);
    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.post(
        '/api/auth/verify-admin-override',
        {
          identifier: identifier.trim(),
          password,
          customerId: evaluation.customerId || ''
        },
        {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        }
      );
      const data = getApiData(res);
      if (!res.ok || !data.success || !data.overrideToken) {
        setErrorMsg(data.message || t('Invalid Admin credentials.'));
        setSubmitting(false);
        return;
      }

      await onApproved?.({
        adminOverrideToken: data.overrideToken,
        approvedByName: data.approvedBy?.name || data.approvedBy?.username || 'Admin'
      });
    } catch (err) {
      setErrorMsg(err?.message || t('Verification failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-gray-900/65 backdrop-blur-xs z-[70] flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={() => !submitting && onClose?.()}
    >
      <div
        className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-amber-200 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-amber-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <LuShieldAlert className="w-5 h-5 shrink-0" />
            <div>
              <h3 className="text-sm font-bold leading-tight">{t('Khata Credit Limit Exceeded')}</h3>
              <p className="text-[11px] text-amber-100">{t('Admin confirmation required to save this bill')}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="text-amber-100 hover:text-white p-1 rounded-md cursor-pointer disabled:opacity-50"
          >
            <LuX className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3.5">
          {/* Customer & Credit Breakdown */}
          <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-amber-200/80">
              <span className="text-gray-600 font-medium">{t('Customer')}</span>
              <span className="font-bold text-gray-900 truncate">{evaluation.customerName || t('Khata Customer')}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-600">{t('Previous Khata Credit')}</span>
              <span className="font-mono font-semibold text-gray-900">₹{formatINR(evaluation.previousCredit)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-600">{t('+ Current Bill Credit')}</span>
              <span className="font-mono font-semibold text-amber-800">+ ₹{formatINR(evaluation.newDueAmount)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-amber-200/80">
              <span className="font-semibold text-gray-900">{t('Total Credit After Bill')}</span>
              <span className="font-mono font-bold text-rose-700">₹{formatINR(evaluation.projectedCredit)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-600">{t('Approved Credit Limit')}</span>
              <span className="font-mono font-semibold text-gray-900">₹{formatINR(evaluation.creditLimit)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1 text-rose-700 font-bold">
              <span>{t('Exceeded By')}</span>
              <span className="font-mono">₹{formatINR(evaluation.exceededBy)}</span>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {isAdminSession && !usePasswordMode ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                <LuUserCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {t('You are logged in as Admin. Confirm to override the credit limit and save this invoice.')}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 justify-end pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmDirect}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {submitting ? <LuLoaderCircle className="w-4 h-4 animate-spin" /> : <LuCheck className="w-4 h-4" />}
                  <span>{t('Confirm & Save Bill (Admin)')}</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleVerifyCredentials} className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-800">
                <LuLock className="w-3.5 h-3.5 text-amber-600" />
                <span>{t('Ask Store Admin to confirm & authorize')}</span>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  {t('Admin Username, Email, or Mobile')}
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t('Enter Store Admin ID')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs focus:border-gray-900 focus:outline-hidden"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  {t('Admin Password')}
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs focus:border-gray-900 focus:outline-hidden"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-2 justify-end pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {submitting ? <LuLoaderCircle className="w-4 h-4 animate-spin" /> : <LuCheck className="w-4 h-4" />}
                  <span>{t('Verify Admin & Save Bill')}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

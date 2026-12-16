import React from 'react';
import {
  Skeleton,
  SkeletonActionBar,
  SkeletonCardGrid,
  SkeletonFilterBar,
  SkeletonKpiGrid,
  SkeletonLedgerEntries,
  SkeletonTableCard,
} from './Skeleton';
import { useTranslation } from '../../context/LanguageContext';

export function PosSkeleton() {
  return (
    <div className="flex flex-col md:grid md:grid-cols-12 gap-2.5 sm:gap-3 h-full min-h-0">
      {/* Mobile POS / Cart tab switcher */}
      <div className="md:hidden grid grid-cols-2 gap-1.5 bg-white p-1.5 rounded-xl border border-gray-200/80 shrink-0">
        <Skeleton className="h-8 rounded-lg" />
        <Skeleton className="h-8 rounded-lg" />
      </div>

      {/* Left Catalog Pane */}
      <div className="md:col-span-6 lg:col-span-7 xl:col-span-8 flex flex-col gap-2.5 sm:gap-3 overflow-hidden h-full min-h-0">
        <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-200/80 shadow-2xs flex gap-2 sm:gap-2.5 items-center shrink-0">
          <Skeleton className="h-9 w-24 sm:w-28 rounded-lg shrink-0" />
          <Skeleton className="h-9 flex-1 rounded-lg" />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pb-1 shrink-0">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-7 w-20 rounded-lg" />
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2 sm:gap-3.5 pb-4 md:pb-2">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white rounded-xl border border-gray-200/80 p-3 space-y-2.5 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-10 rounded-full" />
              </div>
              <Skeleton className="h-3 w-16" />
              <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-6 w-14 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right Cart / Bill Pane */}
      <div className="hidden md:flex md:col-span-6 lg:col-span-5 xl:col-span-4 flex-col bg-white rounded-xl border border-gray-200/80 shadow-2xs p-3.5 justify-between gap-3 h-full min-h-[460px]">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-7 w-20 rounded-lg" />
          </div>
          <Skeleton className="h-9 w-full rounded-lg" />
          <div className="space-y-2 pt-1">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="p-2.5 rounded-xl border border-gray-100 bg-gray-50/70 flex items-center justify-between gap-2"
              >
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-7 w-20 rounded-lg" />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 pt-3 border-t border-gray-100">
          <div className="space-y-2">
            <div className="flex justify-between">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3.5 w-16" />
            </div>
            <div className="flex justify-between">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-5 w-24" />
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {Array.from({ length: 4 }).map((_, idx) => (
              <Skeleton key={idx} className="h-8 rounded-lg" />
            ))}
          </div>
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function TransactionEntrySkeleton() {
  return (
    <div className="space-y-4 pb-10">
      {/* Top 4-col Metadata Card */}
      <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
        ))}
      </div>

      {/* Line Items Table Card */}
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-gray-100 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
          <Skeleton className="h-9 flex-1 rounded-lg" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-28 rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        </div>
        <div className="p-4 space-y-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
              <Skeleton className="col-span-5 h-8 rounded-lg" />
              <Skeleton className="col-span-2 h-8 rounded-lg" />
              <Skeleton className="col-span-2 h-8 rounded-lg" />
              <Skeleton className="col-span-2 h-8 rounded-lg" />
              <Skeleton className="col-span-1 h-8 rounded-lg" />
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Notes & Summary Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white rounded-xl border border-gray-200/80 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Skeleton className="h-9 rounded-lg" />
            <Skeleton className="h-9 rounded-lg" />
            <Skeleton className="h-9 rounded-lg" />
          </div>
          <Skeleton className="h-20 w-full rounded-lg" />
        </div>
        <div className="lg:col-span-5 bg-white rounded-xl border border-gray-200/80 p-4 space-y-3">
          <div className="space-y-2">
            <div className="flex justify-between">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 w-20" />
            </div>
            <div className="flex justify-between">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-3.5 w-16" />
            </div>
            <div className="flex justify-between pt-2 border-t border-gray-100">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-24" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Skeleton className="h-10 rounded-xl" />
            <Skeleton className="h-10 rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReturnScreenSkeleton() {
  return (
    <div className="space-y-4 pb-10">
      <div className="bg-white p-3.5 rounded-xl border border-gray-200/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
        ))}
      </div>
      <SkeletonTableCard rows={3} cols={6} hasHeader hasPagination={false} />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white rounded-xl border border-gray-200/80 p-4 space-y-2.5">
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
        <div className="lg:col-span-5 bg-white rounded-xl border border-gray-200/80 p-4 space-y-3">
          <div className="flex justify-between">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-5 w-24" />
          </div>
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      </div>
      <SkeletonTableCard rows={4} cols={6} hasHeader hasPagination />
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Date Range Bar */}
      <div className="bg-white p-3 rounded-xl border border-gray-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-7 w-20 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-4 w-36" />
      </div>

      {/* 6 KPI Cards */}
      <SkeletonKpiGrid
        count={6}
        colsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3.5"
      />

      {/* Payment Mode Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white rounded-xl border border-gray-200/80 p-3 flex items-center justify-between gap-2"
          >
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-20" />
            </div>
            <Skeleton className="w-8 h-8 rounded-lg" />
          </div>
        ))}
      </div>

      {/* 12-Col Analytics + Tables Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        <div className="lg:col-span-7">
          <SkeletonTableCard rows={6} cols={5} hasHeader hasPagination />
        </div>
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-6 w-24 rounded-lg" />
            </div>
            <SkeletonLedgerEntries count={4} />
          </div>
          <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-6 w-20 rounded-lg" />
            </div>
            <SkeletonLedgerEntries count={4} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function InvoicesSkeleton() {
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-200/80 p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <Skeleton className="h-8 w-28 rounded-xl" />
          <Skeleton className="h-8 w-36 rounded-xl" />
          <Skeleton className="h-8 w-32 rounded-xl" />
        </div>
        <Skeleton className="h-8 w-28 rounded-xl" />
      </div>
      <SkeletonKpiGrid count={5} colsClass="grid-cols-2 sm:grid-cols-5 gap-2" />
      <SkeletonFilterBar pills={3} hasDateRange hasButton />
      <SkeletonTableCard rows={6} cols={7} hasPagination />
    </div>
  );
}

export function BankReconciliationSkeleton() {
  return (
    <div className="space-y-4">
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-3 w-72" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-8 w-24 rounded-lg" />
          <Skeleton className="h-8 w-24 rounded-lg" />
          <Skeleton className="h-8 w-24 rounded-lg" />
          <Skeleton className="h-8 w-36 rounded-lg" />
        </div>
      </div>
      <SkeletonKpiGrid count={4} colsClass="grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5" />
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
        <div className="p-3.5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap gap-1.5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-7 w-24 rounded-md" />
            ))}
          </div>
          <Skeleton className="h-8 w-full sm:w-56 rounded-lg" />
        </div>
        <div className="divide-y divide-gray-100">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="p-3.5 flex items-center justify-between gap-3">
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-3 w-64" />
              </div>
              <Skeleton className="h-6 w-20 rounded-lg shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function RecurringInvoicesSkeleton() {
  return (
    <div className="space-y-4">
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-60" />
          <Skeleton className="h-3 w-80" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-36 rounded-lg" />
          <Skeleton className="h-8 w-28 rounded-lg" />
        </div>
      </div>
      <SkeletonKpiGrid count={4} colsClass="grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5" />
      <SkeletonFilterBar pills={3} />
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden divide-y divide-gray-100">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3 w-64" />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Skeleton className="h-7 w-24 rounded-lg" />
              <Skeleton className="h-7 w-7 rounded-lg" />
              <Skeleton className="h-7 w-7 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function InventorySkeleton() {
  return (
    <div className="space-y-4">
      <SkeletonActionBar leftTitle buttons={3} />
      <SkeletonKpiGrid count={3} colsClass="grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3" />
      <SkeletonFilterBar pills={3} />
      <SkeletonTableCard rows={7} cols={7} hasPagination />
    </div>
  );
}

export function AccountCardsSkeleton({ kpiCount = 3, kpiCols = 'grid-cols-1 sm:grid-cols-3 gap-3' }) {
  return (
    <div className="space-y-4">
      <SkeletonActionBar buttons={1} />
      <SkeletonKpiGrid count={kpiCount} colsClass={kpiCols} />
      <SkeletonFilterBar pills={2} />
      <SkeletonCardGrid count={6} />
    </div>
  );
}

export function SplitLedgerSkeleton({ topKpis = 0 }) {
  return (
    <div className="space-y-4">
      {topKpis > 0 && (
        <SkeletonKpiGrid
          count={topKpis}
          colsClass="grid-cols-2 lg:grid-cols-4 gap-3"
        />
      )}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        <div className="md:col-span-4 bg-white rounded-2xl border border-gray-200/80 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-9 flex-1 rounded-lg" />
            <Skeleton className="h-9 w-9 rounded-lg shrink-0" />
          </div>
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="p-2.5 rounded-xl border border-gray-100 flex items-center justify-between gap-2"
              >
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-2.5 w-24" />
                </div>
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
          </div>
        </div>

        <div className="md:col-span-8 bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100">
            <div className="space-y-1.5">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-8 w-24 rounded-lg" />
              <Skeleton className="h-8 w-24 rounded-lg" />
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-gray-100/70 flex items-center justify-between">
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-6 w-28" />
            </div>
            <Skeleton className="h-4 w-24" />
          </div>
          <SkeletonLedgerEntries count={5} />
        </div>
      </div>
    </div>
  );
}

export function DailyClosingSkeleton() {
  return (
    <div className="space-y-4">
      <SkeletonKpiGrid count={3} colsClass="grid-cols-1 md:grid-cols-3 gap-3.5" />
      <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
        <Skeleton className="h-4 w-44" />
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {Array.from({ length: 7 }).map((_, idx) => (
            <Skeleton key={idx} className="h-14 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <Skeleton className="h-9 rounded-lg" />
          <Skeleton className="h-9 rounded-lg" />
          <Skeleton className="h-9 rounded-lg" />
        </div>
      </div>
      <SkeletonTableCard rows={5} cols={6} hasHeader hasPagination />
    </div>
  );
}

export function ReportsSkeleton() {
  return (
    <div className="space-y-4">
      <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-28 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-8 w-36 rounded-lg" />
      </div>
      <SkeletonKpiGrid count={4} colsClass="grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5" />
      <SkeletonFilterBar pills={3} hasDateRange />
      <SkeletonTableCard rows={6} cols={7} hasHeader hasPagination />
    </div>
  );
}

export function Gstr1ReportSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-24 rounded-lg" />
          ))}
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-24 rounded-lg" />
          <Skeleton className="h-8 w-24 rounded-lg" />
        </div>
      </div>
      <SkeletonKpiGrid count={4} colsClass="grid-cols-2 md:grid-cols-4 gap-3" />
      <SkeletonTableCard rows={6} cols={7} hasPagination />
    </div>
  );
}

export function ExpenseReportsSkeleton() {
  return (
    <div className="space-y-4">
      <SkeletonFilterBar pills={2} hasDateRange hasButton />
      <SkeletonKpiGrid count={5} colsClass="grid-cols-2 lg:grid-cols-5 gap-3" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
          <Skeleton className="h-4 w-40" />
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="flex justify-between">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3 w-16" />
              </div>
              <Skeleton className="h-2.5 w-full rounded-full" />
            </div>
          ))}
        </div>
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
          <Skeleton className="h-4 w-40" />
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="flex justify-between">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3 w-16" />
              </div>
              <Skeleton className="h-2.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      </div>
      <SkeletonTableCard rows={5} cols={5} hasPagination />
    </div>
  );
}

export function GeneralLedgerSkeleton() {
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-200/80 p-4 grid grid-cols-1 md:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, idx) => (
          <Skeleton key={idx} className="h-9 rounded-lg" />
        ))}
      </div>
      <SkeletonKpiGrid count={4} colsClass="grid-cols-2 md:grid-cols-4 gap-3" />
      <SkeletonTableCard rows={6} cols={6} hasPagination />
    </div>
  );
}

export function FinancialStatementSkeleton({ twoCol = true, kpiCount = 3 }) {
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-200/80 p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <Skeleton key={idx} className="h-9 rounded-lg" />
        ))}
      </div>
      <SkeletonKpiGrid
        count={kpiCount}
        colsClass={kpiCount === 4 ? 'grid-cols-1 md:grid-cols-4 gap-3' : 'grid-cols-1 md:grid-cols-3 gap-3'}
      />
      {twoCol ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <SkeletonTableCard rows={6} cols={3} hasHeader hasPagination={false} />
          <SkeletonTableCard rows={6} cols={3} hasHeader hasPagination={false} />
        </div>
      ) : (
        <SkeletonTableCard rows={8} cols={5} hasHeader hasPagination={false} />
      )}
    </div>
  );
}

export function StaffScreenSkeleton() {
  return (
    <div className="space-y-4">
      <SkeletonActionBar leftTitle buttons={1} />
      <SkeletonKpiGrid count={5} colsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3" />
      <SkeletonFilterBar pills={3} />
      <SkeletonTableCard rows={6} cols={6} hasPagination={false} />
    </div>
  );
}

export function SubscriptionScreenSkeleton() {
  return (
    <div className="max-w-6xl mx-auto flex flex-col gap-5 pb-12">
      {/* Current Plan Hero Banner */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-5 w-28 rounded-full" />
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-3.5 w-72" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="h-9 w-32 rounded-lg" />
        </div>
      </div>

      {/* 3 Plan Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white rounded-2xl border border-gray-200/80 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <Skeleton className="h-8 w-32" />
            <div className="space-y-2 pt-2 border-t border-gray-100">
              {Array.from({ length: 5 }).map((__, lineIdx) => (
                <Skeleton key={lineIdx} className="h-3 w-full" />
              ))}
            </div>
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
        ))}
      </div>

      <SkeletonTableCard rows={4} cols={5} hasHeader hasPagination={false} />
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-10">
      {Array.from({ length: 3 }).map((_, cardIdx) => (
        <div
          key={cardIdx}
          className="bg-white rounded-2xl border border-gray-200/80 p-5 space-y-4"
        >
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3.5 w-72" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {Array.from({ length: 4 }).map((__, fIdx) => (
              <div key={fIdx} className="space-y-1.5">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-10 w-full rounded-lg" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function KpiTableSkeleton({ kpiCount = 4, cols = 6, hasAction = false, hasDateRange = true }) {
  const kpiColsClass =
    kpiCount === 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3'
      : kpiCount === 3
        ? 'grid-cols-1 sm:grid-cols-3 gap-3'
        : 'grid-cols-2 lg:grid-cols-4 gap-3';
  return (
    <div className="space-y-4">
      {hasAction && <SkeletonActionBar buttons={1} />}
      <SkeletonKpiGrid count={kpiCount} colsClass={kpiColsClass} />
      <SkeletonFilterBar pills={2} hasDateRange={hasDateRange} />
      <SkeletonTableCard rows={6} cols={cols} hasPagination />
    </div>
  );
}

/**
 * Resolves the exact layout-matched skeleton for any authenticated app tab.
 */
export function ScreenSkeleton({ tab = 'pos' }) {
  const { t } = useTranslation();
  const normalized = tab === 'invoices' ? 'all-sales' : tab;

  let content;
  switch (normalized) {
    case 'pos':
      content = <PosSkeleton />;
      break;
    case 'add-sale':
    case 'purchase-entry':
      content = <TransactionEntrySkeleton />;
      break;
    case 'sell-return':
    case 'purchase-return':
      content = <ReturnScreenSkeleton />;
      break;
    case 'dashboard':
      content = <DashboardSkeleton />;
      break;
    case 'all-sales':
      content = <InvoicesSkeleton />;
      break;
    case 'inventory':
      content = <InventorySkeleton />;
      break;
    case 'bank-accounts':
    case 'upi-accounts':
      content = <AccountCardsSkeleton kpiCount={3} kpiCols="grid-cols-1 sm:grid-cols-3 gap-3" />;
      break;
    case 'expense-categories':
      content = <AccountCardsSkeleton kpiCount={4} kpiCols="grid-cols-2 lg:grid-cols-4 gap-3" />;
      break;
    case 'khata':
    case 'supplier-ledger':
    case 'rojgar-ledger':
      content = <SplitLedgerSkeleton topKpis={0} />;
      break;
    case 'purchase-payment':
      content = <SplitLedgerSkeleton topKpis={4} />;
      break;
    case 'daily-closing':
      content = <DailyClosingSkeleton />;
      break;
    case 'reports':
      content = <ReportsSkeleton />;
      break;
    case 'expense-reports':
      content = <ExpenseReportsSkeleton />;
      break;
    case 'general-ledger':
      content = <GeneralLedgerSkeleton />;
      break;
    case 'trial-balance':
      content = <FinancialStatementSkeleton twoCol={false} kpiCount={3} />;
      break;
    case 'profit-and-loss':
    case 'balance-sheet':
      content = <FinancialStatementSkeleton twoCol kpiCount={4} />;
      break;
    case 'staff':
      content = <StaffScreenSkeleton />;
      break;
    case 'subscription':
      content = <SubscriptionScreenSkeleton />;
      break;
    case 'settings':
      content = <SettingsSkeleton />;
      break;
    case 'purchase-history':
    case 'supplier-purchases':
    case 'rojgar':
    case 'rojgar-payroll':
    case 'chart-of-accounts':
      content = <KpiTableSkeleton kpiCount={5} cols={6} hasAction={normalized === 'rojgar' || normalized === 'chart-of-accounts'} />;
      break;
    case 'purchase-invoices':
    case 'suppliers':
    case 'supplier-payments':
    case 'expenses':
    case 'recurring-expenses':
    case 'cash-transactions':
    case 'bank-transfers':
    case 'journal-entries':
    case 'debit-credit-notes':
      content = <KpiTableSkeleton kpiCount={4} cols={6} hasAction />;
      break;
    case 'supplier-outstanding':
    case 'expense-period':
    case 'cash-bank-book':
      content = <KpiTableSkeleton kpiCount={4} cols={6} hasAction={false} />;
      break;
    default:
      content = <KpiTableSkeleton kpiCount={4} cols={6} hasAction />;
      break;
  }

  return (
    <div role="status" aria-busy="true" aria-label={t('Loading view...')} className="h-full">
      <span className="sr-only">{t('Loading view...')}</span>
      {content}
    </div>
  );
}

/**
 * Full-page AppLayout shell skeleton (sidebar rail + header + screen skeleton + mobile bottom bar).
 */
export function AppShellSkeleton({ tab = 'pos' }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('Loading view...')}
      className="h-dvh w-full overflow-hidden bg-gray-100 flex font-sans dashboard-shell"
    >
      <span className="sr-only">{t('Loading view...')}</span>
      {/* Desktop collapsed rail skeleton */}
      <aside className="hidden lg:flex h-dvh w-[63px] shrink-0 bg-white border-r border-gray-200 flex-col py-3.5 px-2.5 gap-3">
        <Skeleton className="w-8 h-8 rounded-lg mx-auto" />
        <div className="border-t border-gray-100 pt-3 space-y-2.5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <Skeleton key={idx} className="w-9 h-9 rounded-lg mx-auto" />
          ))}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col h-dvh min-w-0 overflow-hidden">
        <header className="bg-white border-b border-gray-200/80 flex items-center justify-between p-[12px] lg:px-[24px] shrink-0">
          <div className="flex items-center gap-[12px] min-w-0 flex-1">
            <Skeleton className="lg:hidden w-8 h-8 rounded-lg shrink-0" />
            <div className="space-y-1.5 min-w-0">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <Skeleton className="h-8 w-20 rounded-full" />
            <Skeleton className="h-[30px] w-[30px] rounded-full" />
            <Skeleton className="h-[30px] w-[30px] rounded-full" />
          </div>
        </header>

        <main
          className={`flex-1 min-w-0 ${
            tab === 'pos'
              ? 'p-[12px] lg:p-[24px] md:overflow-hidden overflow-y-auto'
              : 'p-[12px] lg:p-[24px] overflow-y-auto'
          }`}
        >
          <ScreenSkeleton tab={tab} />
        </main>

        {/* Mobile bottom navigation bar skeleton */}
        <div className="lg:hidden bg-white border-t border-gray-200/90 min-h-14 px-3 flex items-center justify-around shrink-0">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="flex flex-col items-center gap-1">
              <Skeleton className="w-6 h-6 rounded-md" />
              <Skeleton className="w-10 h-2.5 rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Auth screen skeleton matching AuthScreenShell dimensions.
 */
export function AuthScreenSkeleton() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('Loading view...')}
      className="min-h-dvh flex flex-col justify-center items-center px-[12px] py-4 bg-gray-100/70"
    >
      <span className="sr-only">{t('Loading view...')}</span>
      <div className="w-full min-w-[296px] max-w-[351px] space-y-4">
        <div className="flex justify-center">
          <Skeleton className="h-8 w-44 rounded-full" />
        </div>
        <div className="flex flex-col items-center gap-2">
          <Skeleton className="h-12 w-36 rounded-xl" />
          <Skeleton className="h-3.5 w-48" />
        </div>
        <div className="bg-white rounded-[20px] border border-gray-200/80 p-5 space-y-4 shadow-2xs">
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
          <Skeleton className="h-10 w-full rounded-xl" />
          <div className="flex justify-between pt-1">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Public marketing / pricing / features / support landing skeleton matching WebsiteChrome.
 */
export function PublicLandingSkeleton() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('Loading view...')}
      className="min-h-dvh bg-[#fdfbf7]"
    >
      <span className="sr-only">{t('Loading view...')}</span>
      {/* Navbar */}
      <header className="border-b border-[#022159]/10 bg-[#fdfbf7]/95">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Skeleton tone="warm" className="h-9 w-36 rounded-lg" />
          <div className="hidden md:flex items-center gap-5">
            <Skeleton tone="warm" className="h-4 w-16" />
            <Skeleton tone="warm" className="h-4 w-16" />
            <Skeleton tone="warm" className="h-4 w-16" />
            <Skeleton tone="warm" className="h-4 w-16" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton tone="warm" className="h-9 w-20 rounded-lg" />
            <Skeleton tone="warm" className="h-9 w-24 rounded-lg" />
          </div>
        </div>
      </header>

      {/* Hero + Cards */}
      <main className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16 space-y-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-4">
            <Skeleton tone="warm" className="h-6 w-44 rounded-full" />
            <Skeleton tone="warm" className="h-10 w-full max-w-lg rounded-lg" />
            <Skeleton tone="warm" className="h-10 w-3/4 rounded-lg" />
            <Skeleton tone="warm" className="h-4 w-full max-w-md" />
            <Skeleton tone="warm" className="h-4 w-2/3 max-w-sm" />
            <div className="flex flex-wrap gap-3 pt-2">
              <Skeleton tone="warm" className="h-11 w-36 rounded-lg" />
              <Skeleton tone="warm" className="h-11 w-32 rounded-lg" />
            </div>
          </div>
          <div className="lg:col-span-5 rounded-2xl border border-[#022159]/10 bg-[#f7f4ee] p-6 space-y-4">
            <Skeleton tone="warm" className="h-5 w-36" />
            <div className="grid grid-cols-2 gap-3">
              <Skeleton tone="warm" className="h-20 rounded-xl" />
              <Skeleton tone="warm" className="h-20 rounded-xl" />
            </div>
            <Skeleton tone="warm" className="h-32 w-full rounded-xl" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-[#022159]/10 bg-white p-5 space-y-3"
            >
              <Skeleton tone="warm" className="h-9 w-9 rounded-lg" />
              <Skeleton tone="warm" className="h-5 w-36" />
              <Skeleton tone="warm" className="h-3.5 w-full" />
              <Skeleton tone="warm" className="h-3.5 w-4/5" />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

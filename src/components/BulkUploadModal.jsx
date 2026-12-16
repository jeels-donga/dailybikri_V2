import React, { useState, useRef } from 'react';
import {
  LuX,
  LuUpload,
  LuFileSpreadsheet,
  LuDownload,
  LuCircleAlert,
  LuCircleCheckBig,
  LuFileText,
  LuTrash2,
  LuLoaderCircle,
  LuRefreshCw,
  LuInfo
} from 'react-icons/lu';
import { BULK_PRODUCT_TEMPLATE_HEADERS, parseBulkProductRows } from '../utils/bulkProductParser';
import {
  buildXlsxBlob,
  objectsToCsv,
  parseSpreadsheetBuffer,
  triggerBlobDownload
} from '../utils/spreadsheet';
import { useTranslation } from '../context/LanguageContext';
import useVirtualRows from './common/useVirtualRows';
import { apiClient, getApiData } from '../utils/apiClient';

export default function BulkUploadModal({ isOpen, onClose, onRefresh, token }) {
  const { t } = useTranslation();
  if (!isOpen) return null;

  const [file, setFile] = useState(null);
  const [parsedProducts, setParsedProducts] = useState([]);
  const [invalidRows, setInvalidRows] = useState([]);
  const [updateIfExists, setUpdateIfExists] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef(null);
  const mobilePreviewRef = useRef(null);
  const tablePreviewRef = useRef(null);
  const mobileVirtual = useVirtualRows({
    containerRef: mobilePreviewRef,
    count: parsedProducts.length,
    rowHeight: 80
  });
  const desktopVirtual = useVirtualRows({
    containerRef: tablePreviewRef,
    count: parsedProducts.length,
    rowHeight: 56
  });

  // 1. Download Template Excel (.xlsx)
  const handleDownloadExcel = async () => {
    try {
      const colWidths = [
        32, // Product Name
        18, // Variant Name
        16, // Category
        14, // Selling Price
        10, // MRP
        10, // Discount
        10, // Stock
        12, // Cost Price
        14, // GST Rate (%)
        12, // Tax Type
        16, // Unit
        18, // Barcode
        12, // HSN Code
        16, // Min Stock Alert
        14  // SKU
      ];
      const blob = await buildXlsxBlob([], 'Product Template', colWidths, BULK_PRODUCT_TEMPLATE_HEADERS);
      triggerBlobDownload(blob, 'Product_Import_Template.xlsx');
    } catch (err) {
      console.error('Failed to download Excel template:', err);
      alert(t('Could not generate Excel template file.'));
    }
  };

  // 2. Download Template CSV (.csv)
  const handleDownloadCsv = async () => {
    try {
      const csvBody = await objectsToCsv([], BULK_PRODUCT_TEMPLATE_HEADERS);
      const csvContent = '\uFEFF' + csvBody;
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      triggerBlobDownload(blob, 'Product_Import_Template.csv');
    } catch (err) {
      console.error('Failed to download CSV template:', err);
      alert(t('Could not generate CSV template file.'));
    }
  };

  // Process & Parse File
  const processFile = (selectedFile) => {
    if (!selectedFile) return;
    setStatusMessage(null);
    setFile(selectedFile);

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const rawJson = await parseSpreadsheetBuffer(e.target.result, selectedFile.name);

        if (!rawJson || rawJson.length === 0) {
          setStatusMessage({ type: 'error', text: 'The uploaded sheet is empty. Please add product rows.' });
          setParsedProducts([]);
          setInvalidRows([]);
          return;
        }

        const { parsedProducts: validList, invalidRows: invalidList } = parseBulkProductRows(rawJson);

        setParsedProducts(validList);
        setInvalidRows(invalidList);

        if (validList.length === 0) {
          setStatusMessage({ 
            type: 'error', 
            text: 'No valid products found. Ensure columns match "Product Name" and "Selling Price".' 
          });
        }
      } catch (err) {
        console.error('File parsing error:', err);
        setStatusMessage({ type: 'error', text: 'Error reading file. Please upload a valid .xlsx or .csv file.' });
        setParsedProducts([]);
      }
    };
    reader.readAsArrayBuffer(selectedFile);
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleReset = () => {
    setFile(null);
    setParsedProducts([]);
    setInvalidRows([]);
    setStatusMessage(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Submit to Backend API
  const handleUploadSubmit = async () => {
    if (!parsedProducts.length) return;
    setIsUploading(true);
    setStatusMessage(null);

    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.post(
        '/api/products/bulk',
        {
          products: parsedProducts,
          updateIfExists
        },
        {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        }
      );

      const data = getApiData(res);
      if (res.ok && data.success) {
        setStatusMessage({
          type: 'success',
          text: data.message || t('Successfully uploaded {{count}} products!', { count: data.total })
        });
        if (onRefresh) await onRefresh();
        setTimeout(() => {
          handleReset();
          onClose();
        }, 1200);
      } else {
        setStatusMessage({
          type: 'error',
          text: data.message || 'Failed to upload products. Please check the sheet.'
        });
      }
    } catch (err) {
      console.error('Upload error:', err);
      setStatusMessage({ type: 'error', text: 'Network error connecting to server.' });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col my-auto max-h-[92dvh] animate-scaleIn border border-slate-200">
        
        {/* Header */}
        <div className="bg-slate-900 text-white px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold">
              <LuFileSpreadsheet className="w-[18px] h-[18px]" />
            </div>
            <div>
              <h3 className="font-semibold text-sm sm:text-base leading-tight">{t('Bulk Upload Products')}</h3>
              <p className="text-[11px] text-slate-400">{t('Import hundreds of products at once from Excel or CSV')}</p>
            </div>
          </div>
          <button
            onClick={() => { handleReset(); onClose(); }}
            className="text-slate-400 hover:text-white transition-colors p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4">
          
          {/* Step 1: Download Sample Sheet Template Banner */}
          <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <LuFileText className="w-[18px] h-[18px]" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-emerald-950">{t('Download Sample Format Template')}</h4>
                <p className="text-[11px] text-emerald-800 mt-0.5 leading-snug">
                  {t('Fill this ready-made sheet with your items, prices, and stock, then upload below.')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
              <button
                type="button"
                onClick={handleDownloadExcel}
                className="flex-1 sm:flex-none px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg text-xs flex items-center justify-center gap-1.5 shadow-2xs transition-all cursor-pointer"
              >
                <LuDownload className="w-[18px] h-[18px]" />
                <span>{t('Excel (.xlsx)')}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="flex-1 sm:flex-none px-3 py-2 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-semibold rounded-lg text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <LuDownload className="w-[18px] h-[18px] text-emerald-700" />
                <span>{t('CSV (.csv)')}</span>
              </button>
            </div>
          </div>

          {/* Status Alert Banner */}
          {statusMessage && (
            <div className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2.5 transition-all ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}>
              {statusMessage.type === 'success' ? (
                <LuCircleCheckBig className="w-[18px] h-[18px] text-emerald-600 shrink-0" />
              ) : (
                <LuCircleAlert className="w-[18px] h-[18px] text-rose-600 shrink-0" />
              )}
              <span className="flex-1">{statusMessage.text}</span>
            </div>
          )}

          {/* Step 2: Drag & Drop Upload Zone */}
          {!file ? (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-6 sm:p-8 text-center cursor-pointer transition-all ${
                isDragOver 
                  ? 'border-emerald-500 bg-emerald-50/50 scale-[0.99]' 
                  : 'border-slate-300 hover:border-slate-400 bg-slate-50/50 hover:bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <div className="w-12 h-12 mx-auto rounded-full bg-slate-200/80 flex items-center justify-center text-slate-700 mb-3 shadow-inner">
                <LuUpload className="w-6 h-6 text-slate-600" />
              </div>
              <h4 className="text-sm font-bold text-slate-800">
                {t('Click to browse or drag & drop your sheet here')}
              </h4>
              <p className="text-xs text-slate-500 mt-1">
                {t('Supports Excel (.xlsx) and CSV (.csv) files up to 10MB')}
              </p>
              <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200/60 text-slate-600 text-[11px] font-medium">
                <LuInfo className="w-[18px] h-[18px]" />
                <span>{t('Auto-generates barcodes if left blank in sheet')}</span>
              </div>
            </div>
          ) : (
            /* Selected File Card */
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <LuFileSpreadsheet className="w-[18px] h-[18px]" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-800 truncate">{file.name}</p>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {t('{{kb}} KB • {{count}} items detected', { kb: (file.size / 1024).toFixed(1), count: parsedProducts.length })}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <LuRefreshCw className="w-[18px] h-[18px]" />
                  <span className="hidden sm:inline">{t('Change')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                  title={t('Remove file')}
                >
                  <LuTrash2 className="w-[18px] h-[18px]" />
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .csv"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          )}

          {/* Invalid Rows Warning Banner (if any) */}
          {invalidRows.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-bold text-amber-950">
                <LuCircleAlert className="w-[18px] h-[18px] text-amber-600 shrink-0" />
                <span>{t('{{count}} row(s) have missing required fields and will be skipped:', { count: invalidRows.length })}</span>
              </div>
              <ul className="mt-1.5 space-y-0.5 pl-6 list-disc text-[11px] text-amber-800 max-h-20 overflow-y-auto font-mono">
                {invalidRows.slice(0, 5).map((r, i) => (
                  <li key={i}>{t('Row {{row}}:', { row: r.rowNumber })} {r.name ? `"${r.name}" - ` : ''}{t(r.reason)}</li>
                ))}
                {invalidRows.length > 5 && (
                  <li>{t('...and {{count}} more rows', { count: invalidRows.length - 5 })}</li>
                )}
              </ul>
            </div>
          )}

          {/* Step 3: Parsed Products Preview Table */}
          {parsedProducts.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800">{t('Preview Data to Upload:')}</span>
                  <span className="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full text-[11px]">
                    {t('{{count}} valid items', { count: parsedProducts.length })}
                  </span>
                </div>

                {/* Overwrite barcode option */}
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={updateIfExists}
                    onChange={(e) => setUpdateIfExists(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded-sm border-slate-300 focus:ring-emerald-500 cursor-pointer accent-emerald-600"
                  />
                  <span>{t('Update product if Barcode already exists')}</span>
                </label>
              </div>

              {/* Mobile Card Preview (< sm) */}
              <div ref={mobilePreviewRef} className="sm:hidden border border-slate-200 rounded-xl max-h-56 overflow-y-auto">
                {mobileVirtual.topHeight > 0 && (
                  <div style={{ height: mobileVirtual.topHeight }} aria-hidden="true" />
                )}
                {parsedProducts.slice(mobileVirtual.start, mobileVirtual.end).map((p, offset) => {
                  const idx = mobileVirtual.start + offset;
                  return (
                  <div key={idx} style={{ height: 80 }} className="p-2.5 space-y-1 text-xs border-b border-slate-100 overflow-hidden">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[10px] text-slate-400 mr-1">#{idx + 1}</span>
                        <span className="font-semibold text-slate-900 break-words">{p.name}</span>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap gap-1.5">
                          <span className="px-1.5 py-0.5 bg-slate-100 rounded">{t(p.category)}</span>
                          <span>{t('GST')} {p.gstRate}% {p.isTaxInclusive ? t('(Inc)') : t('(Exc)')}</span>
                          {p.hasVariants && p.variants?.length > 0 && (
                            <span className="bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded font-semibold">
                              {t('{{count}} Variants', { count: p.variants.length })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-slate-900">
                          {p.hasVariants && p.minSellingPrice !== p.maxSellingPrice
                            ? `₹${p.minSellingPrice}–₹${p.maxSellingPrice}`
                            : `₹${p.sellingPrice}`}
                        </div>
                        <div className={`text-[10px] font-mono ${p.stock > 0 ? 'text-slate-600' : 'text-amber-600'}`}>
                          {t('Stock')}: {p.stock}
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })}
                {mobileVirtual.bottomHeight > 0 && (
                  <div style={{ height: mobileVirtual.bottomHeight }} aria-hidden="true" />
                )}
              </div>

              {/* Desktop / Tablet Table Container (>= sm) */}
              <div ref={tablePreviewRef} className="hidden sm:block border border-slate-200 rounded-xl overflow-x-auto max-h-56 overflow-y-auto">
                <table className="w-full min-w-[640px] text-left border-collapse text-xs">
                  <thead className="bg-slate-100 text-slate-600 text-[11px] uppercase font-bold sticky top-0 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">{t('Product Name')}</th>
                      <th className="py-2 px-3">{t('Category')}</th>
                      <th className="py-2 px-3 text-right">{t('MRP')}</th>
                      <th className="py-2 px-3 text-right">{t('Selling')}</th>
                      <th className="py-2 px-3 text-right">{t('Stock')}</th>
                      <th className="py-2 px-3 text-center">{t('GST')}</th>
                      <th className="py-2 px-3 font-mono">{t('Barcode')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {desktopVirtual.topHeight > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={8} style={{ height: desktopVirtual.topHeight, padding: 0 }} />
                      </tr>
                    )}
                    {parsedProducts.slice(desktopVirtual.start, desktopVirtual.end).map((p, offset) => {
                      const idx = desktopVirtual.start + offset;
                      return (
                      <tr key={idx} style={{ height: 56 }} className="hover:bg-slate-50/70 border-b border-slate-100">
                        <td className="py-2.5 px-3 font-mono text-slate-400 align-top">{idx + 1}</td>
                        <td className="py-2.5 px-3 max-w-[220px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900 truncate" title={p.name}>
                              {p.name}
                            </span>
                            {p.hasVariants && p.variants?.length > 0 && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-700">
                                {t('{{count}} Variants', { count: p.variants.length })}
                              </span>
                            )}
                          </div>
                          {p.hasVariants && p.variants?.length > 0 && (
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate" title={p.variants.map(v => v.title).join(', ')}>
                              {p.variants.map(v => v.title).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 align-top">
                          <span className="px-1.5 py-0.5 bg-slate-100 rounded text-[10px]">{t(p.category)}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400 align-top">
                          {p.originalPrice > 0 ? `₹${p.originalPrice}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 align-top">
                          {p.hasVariants && p.minSellingPrice !== p.maxSellingPrice
                            ? `₹${p.minSellingPrice} - ₹${p.maxSellingPrice}`
                            : `₹${p.sellingPrice}`}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold align-top">
                          <span className={p.stock > 0 ? 'text-slate-700' : 'text-amber-600'}>
                            {p.stock}
                          </span>
                          {p.hasVariants && (
                            <span className="text-[9px] text-slate-400 block font-normal leading-tight">{t('Total')}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center align-top">
                          <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                            {p.gstRate}% {p.isTaxInclusive ? t('(Inc)') : t('(Exc)')}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 align-top">
                          {p.hasVariants ? (
                            p.variants.every(v => v.barcode) ? (
                              <span className="text-[10px] text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded font-mono font-semibold">
                                {t('{{count}} Barcodes', { count: p.variants.length })}
                              </span>
                            ) : (
                              <span className="italic text-slate-400 text-[10px]">{t('Auto-generated')}</span>
                            )
                          ) : (
                            p.barcode ? p.barcode : <span className="italic text-slate-400 text-[10px]">{t('Auto-generated')}</span>
                          )}
                        </td>
                      </tr>
                      );
                    })}
                    {desktopVirtual.bottomHeight > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={8} style={{ height: desktopVirtual.bottomHeight, padding: 0 }} />
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Bar */}
        <div className="bg-slate-50 px-4 sm:px-5 py-3.5 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500">
            {parsedProducts.length > 0 ? (
              <span>{t('Ready to import {{count}} products', { count: parsedProducts.length })}</span>
            ) : (
              <span>{t('Upload sheet to preview items')}</span>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => { handleReset(); onClose(); }}
              className="flex-1 sm:flex-none px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              onClick={handleUploadSubmit}
              disabled={isUploading || parsedProducts.length === 0}
              className="flex-1 sm:flex-none bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-50 text-white font-semibold py-2 px-5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
            >
              {isUploading ? (
                <>
                  <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />
                  <span>{t('Importing {{count}} Products...', { count: parsedProducts.length })}</span>
                </>
              ) : (
                <>
                  <LuUpload className="w-[18px] h-[18px]" />
                  <span>{parsedProducts.length > 0 ? t('Upload {{count}} Products', { count: parsedProducts.length }) : t('Upload Sheet')}</span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}

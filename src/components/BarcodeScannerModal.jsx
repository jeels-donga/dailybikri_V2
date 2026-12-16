import React, { useEffect, useRef, useState } from 'react';
import { LuCamera, LuX, LuRefreshCw, LuUpload, LuCircleCheck, LuCircleAlert, LuVolume2 } from 'react-icons/lu';
import { useTranslation } from '../context/LanguageContext';

export default function BarcodeScannerModal({ isOpen, onClose, onScanSuccess, products = [] }) {
  const { t } = useTranslation();
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [lastScanned, setLastScanned] = useState(null);
  const html5QrCodeRef = useRef(null);
  const fileInputRef = useRef(null);

  // Play audio beep using Web Audio API
  const playBeep = () => {
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, audioCtx.currentTime); // 880Hz A5 beep
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.12);
    } catch {
      // Audio autoplay policy fallback
    }
  };

  // Find camera devices
  useEffect(() => {
    if (!isOpen) return undefined;
    let isMounted = true;

    import('html5-qrcode')
      .then(({ Html5Qrcode }) => Html5Qrcode.getCameras())
      .then((devices) => {
        if (!isMounted) return;
        if (devices && devices.length > 0) {
          setCameras(devices);
          // Prefer back / environment camera
          const backCam = devices.find(d => 
            d.label.toLowerCase().includes('back') || 
            d.label.toLowerCase().includes('rear') || 
            d.label.toLowerCase().includes('environment')
          );
          setSelectedCameraId(backCam ? backCam.id : devices[0].id);
        } else {
          setErrorMessage('No camera devices found. You can upload a barcode image instead.');
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        console.warn('Camera enumeration error:', err);
        setErrorMessage('Camera access permission required. Please allow camera access in your browser or upload an image.');
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  // Start / Stop Scanner when camera selected or modal opens
  useEffect(() => {
    if (!isOpen || !selectedCameraId) return undefined;
    let cancelled = false;
    let html5QrCode = null;

    import('html5-qrcode').then(({ Html5Qrcode }) => {
      if (cancelled) return;
      const qrCodeId = 'reader-camera-view';
      html5QrCode = new Html5Qrcode(qrCodeId);
      html5QrCodeRef.current = html5QrCode;

      const config = {
        fps: 15,
        qrbox: { width: 250, height: 250 },
        aspectRatio: 1.0,
      };

      html5QrCode.start(
        selectedCameraId,
        config,
        (decodedText) => {
          handleCodeDetected(decodedText);
        },
        () => {
          // Continuous scan frame error, safely ignore
        }
      )
      .then(() => {
        if (!cancelled) {
          setIsScanning(true);
          setErrorMessage('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Failed to start camera:', err);
          setIsScanning(false);
          setErrorMessage(t('Camera error: {{message}}', { message: err.message || t('Could not start camera video stream.') }));
        }
      });
    });

    return () => {
      cancelled = true;
      if (html5QrCode && html5QrCode.isScanning) {
        html5QrCode.stop()
          .then(() => html5QrCode.clear())
          .catch(console.error);
      }
    };
  }, [isOpen, selectedCameraId]);

  if (!isOpen) return null;

  // Code detection handler with debounce & match
  const handleCodeDetected = (code) => {
    const trimmed = (code || '').trim();
    if (!trimmed) return;

    playBeep();

    const trimmedLower = trimmed.toLowerCase();

    // 1. Check variant barcode or SKU
    let matched = null;
    for (const p of products) {
      if (p.hasVariants && p.variants?.length > 0) {
        const matchedVar = p.variants.find(v => 
          (v.barcode && v.barcode.toLowerCase() === trimmedLower) ||
          (v.sku && v.sku.toLowerCase() === trimmedLower)
        );
        if (matchedVar) {
          matched = p;
          break;
        }
      }
    }

    // 2. Check product barcode, SKU, ID, or name
    if (!matched) {
      matched = products.find(p => 
        (p.barcode && p.barcode.toLowerCase() === trimmedLower) ||
        p.id === trimmed ||
        p._id === trimmed ||
        (p.sku && p.sku.toLowerCase() === trimmedLower) ||
        (p.name && p.name.toLowerCase() === trimmedLower)
      );
    }

    setLastScanned({
      code: trimmed,
      product: matched || null,
      time: new Date().toLocaleTimeString()
    });

    onScanSuccess(trimmed, matched);
  };

  // Image file upload fallback
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const html5QrCode = html5QrCodeRef.current || new Html5Qrcode('reader-camera-view');
      const result = await html5QrCode.scanFile(file, true);
      handleCodeDetected(result);
    } catch (err) {
      alert(t('Could not decode barcode or QR code from image: {{message}}', { message: err.message || t('Invalid barcode') }));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-xl max-w-md w-full overflow-hidden flex flex-col my-auto max-h-[92dvh] border border-gray-200/80 animate-scaleIn">
        
        {/* Header Bar */}
        <div className="bg-gray-900 text-white px-4 py-3 sm:py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <LuCamera className="w-[18px] h-[18px] text-gray-300" />
            <div>
              <h3 className="font-semibold text-xs sm:text-sm">{t('Barcode scanner')}</h3>
              <p className="text-[10px] sm:text-[11px] text-gray-400">{t('Align camera with barcode or QR code')}</p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className="text-gray-400 hover:text-white transition-colors p-1 rounded-md cursor-pointer"
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Viewfinder Container */}
        <div className="p-3 sm:p-4 bg-gray-950 flex flex-col items-center justify-center relative min-h-[250px] sm:min-h-[300px]">
          <div 
            id="reader-camera-view" 
            className="w-full max-w-[240px] sm:max-w-[280px] aspect-square rounded-lg overflow-hidden bg-black relative border border-gray-800"
          ></div>

          {/* Laser Scan Animation Overlay */}
          {isScanning && (
            <div className="absolute inset-x-8 top-12 bottom-12 pointer-events-none flex flex-col justify-center items-center">
              <div className="w-56 h-56 border border-white/20 rounded-lg relative">
                <div className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-white/80 rounded-tl-xs"></div>
                <div className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-white/80 rounded-tr-xs"></div>
                <div className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-white/80 rounded-bl-xs"></div>
                <div className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-white/80 rounded-br-xs"></div>
                <div className="w-full h-px bg-red-500/90 shadow-sm animate-pulse my-auto absolute top-1/2 -translate-y-1/2"></div>
              </div>
              <p className="text-gray-300 text-[11px] mt-3 bg-gray-900/80 px-2.5 py-0.5 rounded-full font-mono">
                {t('Align code inside frame')}
              </p>
            </div>
          )}

          {/* Error Message */}
          {errorMessage && (
            <div className="absolute inset-4 bg-gray-900/95 text-white p-4 rounded-lg flex flex-col items-center justify-center text-center gap-2">
              <LuCircleAlert className="w-6 h-6 text-amber-400" />
              <p className="text-xs text-gray-300 max-w-xs">{errorMessage}</p>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="mt-2 bg-gray-100 hover:bg-gray-200 text-gray-900 text-xs font-medium px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <LuUpload className="w-[18px] h-[18px]" />
                {t('Upload image instead')}
              </button>
            </div>
          )}
        </div>

        {/* Controls & Feedback */}
        <div className="p-3.5 bg-gray-50/70 border-t border-gray-200/80 space-y-2.5">
          
          {/* Last Scanned Feedback Banner */}
          {lastScanned && (
            <div className={`p-2 rounded-lg border text-xs flex items-center justify-between ${
              lastScanned.product 
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
                : 'bg-gray-100 border-gray-200 text-gray-800'
            }`}>
              <div className="flex items-center gap-2">
                <LuCircleCheck className="w-[18px] h-[18px] shrink-0 text-emerald-600" />
                <div>
                  <span className="font-medium">
                    {lastScanned.product ? lastScanned.product.name : t('Unknown code')}
                  </span>
                  <span className="block text-[10px] text-gray-500 font-mono">
                    {t('Code')}: {lastScanned.code} {lastScanned.product ? `(₹${lastScanned.product.sellingPrice})` : ''}
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-medium bg-white px-2 py-0.5 rounded border border-gray-200 text-gray-700">
                {t('Added to cart')}
              </span>
            </div>
          )}

          {/* Camera Selector & Image Upload Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {cameras.length > 1 && (
              <select
                value={selectedCameraId}
                onChange={(e) => setSelectedCameraId(e.target.value)}
                className="flex-1 min-w-[160px] bg-white border border-gray-200 text-gray-800 text-xs rounded-lg px-2.5 py-1.5 font-medium focus:border-gray-900 focus:outline-hidden"
              >
                {cameras.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.label || t('Camera {{id}}...', { id: c.id.substring(0, 5) })}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 font-medium px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              title={t('Upload Barcode or QR Image')}
            >
              <LuUpload className="w-[18px] h-[18px] text-gray-500" />
              <span>{t('Image file')}</span>
            </button>
            <input 
              ref={fileInputRef} 
              type="file" 
              accept="image/*" 
              onChange={handleFileUpload} 
              className="hidden" 
            />

            <button
              onClick={onClose}
              className="bg-gray-900 hover:bg-gray-800 text-white font-medium px-3.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer shadow-xs"
            >
              {t('Done billing')}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}

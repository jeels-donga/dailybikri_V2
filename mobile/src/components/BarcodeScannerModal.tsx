import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Camera, CameraView, BarcodeScanningResult, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import {
  LuCamera,
  LuCircleAlert,
  LuCircleCheck,
  LuFlashlight,
  LuFlashlightOff,
  LuImage,
  LuSwitchCamera,
} from 'react-icons/lu';
import { ReactIcon } from './ReactIcon';
import { Product } from '../types';
import { useTheme } from '../context/ThemeContext';
import { getWebAutofillVars } from '../utils/webAutofill';
import { useResponsive } from '../utils/responsive';
import {
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  ModalHeader,
  ThemedButton,
  useKeyboardScrollOnFocus,
} from './UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

function ManualBarcodeRow({
  value,
  onChangeText,
  onSubmit,
}: {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const keyboardScroll = useKeyboardScrollOnFocus();
  const focusTokenRef = useRef<object>({});

  return (
    <View style={styles.manualRow}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        onFocus={() => keyboardScroll?.onInputFocus(focusTokenRef.current)}
        onBlur={() => keyboardScroll?.onInputBlur(focusTokenRef.current)}
        returnKeyType="done"
        placeholder={t('Type or scan with USB/BT scanner...')}
        placeholderTextColor={tokens.textMuted}
        style={[
          styles.manualInput,
          {
            backgroundColor: tokens.inputBg,
            borderColor: tokens.borderStrong,
            color: tokens.text,
          },
          getWebAutofillVars(tokens.inputBg, tokens.text),
        ]}
      />
      <ThemedButton title="Add" icon="checkmark" compact onPress={onSubmit} />
    </View>
  );
}

export interface BarcodeScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onScanResult: (code: string) => void;
  products?: Product[];
  title?: string;
  subtitle?: string;
  keepOpenOnScan?: boolean;
}

export default function BarcodeScannerModal({
  visible,
  onClose,
  onScanResult,
  products = [],
  title = 'Scan Product Barcode / QR',
  subtitle = 'Point your camera at a barcode or QR code',
  keepOpenOnScan = false,
}: BarcodeScannerModalProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [manualCode, setManualCode] = useState('');
  const [lastScanned, setLastScanned] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const lastScanTimeRef = useRef(0);
  const lastScanValueRef = useRef('');

  useEffect(() => {
    if (visible) {
      setErrorMsg('');
      if (permission && !permission.granted && permission.canAskAgain) {
        requestPermission();
      }
    } else {
      setTorch(false);
      setLastScanned('');
    }
  }, [visible]);

  const handleDetectedCode = (rawCode: string) => {
    const clean = String(rawCode || '').trim();
    if (!clean) return;
    const now = Date.now();
    if (lastScanValueRef.current === clean && now - lastScanTimeRef.current < 1600) {
      return;
    }
    lastScanValueRef.current = clean;
    lastScanTimeRef.current = now;

    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }

    setLastScanned(clean);
    onScanResult(clean);
    if (!keepOpenOnScan) {
      onClose();
    }
  };

  const handleCameraBarcode = (result: BarcodeScanningResult) => {
    if (result?.data) {
      handleDetectedCode(result.data);
    }
  };

  const handlePickImageScan = async () => {
    setErrorMsg('');
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      const results = await Camera.scanFromURLAsync(picked.assets[0].uri, [
        'ean13',
        'ean8',
        'upc_a',
        'upc_e',
        'code128',
        'code39',
        'code93',
        'qr',
        'aztec',
        'datamatrix',
        'pdf417',
      ]);
      if (results && results.length > 0 && results[0]?.data) {
        handleDetectedCode(results[0].data);
      } else {
        setErrorMsg('No readable barcode or QR code detected in the selected image.');
      }
    } catch {
      setErrorMsg('Unable to scan from gallery image on this device.');
    }
  };

  const handleManualSubmit = () => {
    const clean = manualCode.trim();
    if (!clean) return;
    setManualCode('');
    handleDetectedCode(clean);
  };

  const matchedProduct = lastScanned
    ? products.find((p) => {
        const q = lastScanned.toLowerCase();
        if (p.barcode?.toLowerCase() === q || p.sku?.toLowerCase() === q) return true;
        return p.variants?.some(
          (v) => v.barcode?.toLowerCase() === q || v.sku?.toLowerCase() === q
        );
      })
    : null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardModalOverlay style={styles.overlay}>
        <View
          style={[
            styles.sheet,
            r.modalCardStyle(),
            { backgroundColor: tokens.card, borderColor: tokens.border },
          ]}
        >
          <ModalHeader title={title} subtitle={subtitle} onClose={onClose} />
          <KeyboardAwareScrollView bounces={false} style={{ flexShrink: 1 }}>

          {/* Camera Viewport */}
          <View style={styles.cameraContainer}>
            {permission?.granted ? (
              <>
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing={facing}
                  enableTorch={torch}
                  barcodeScannerSettings={{
                    barcodeTypes: [
                      'ean13',
                      'ean8',
                      'upc_a',
                      'upc_e',
                      'code128',
                      'code39',
                      'code93',
                      'qr',
                      'aztec',
                      'datamatrix',
                      'pdf417',
                      'itf14',
                      'codabar',
                    ],
                  }}
                  onBarcodeScanned={handleCameraBarcode}
                />
                {/* Reticle Frame */}
                <View style={styles.reticleOverlay} pointerEvents="none">
                  <View
                    style={[
                      styles.reticleBox,
                      { width: Math.min(220, Math.max(160, r.width - 96)) },
                    ]}
                  >
                    <View style={[styles.corner, styles.tl]} />
                    <View style={[styles.corner, styles.tr]} />
                    <View style={[styles.corner, styles.bl]} />
                    <View style={[styles.corner, styles.br]} />
                  </View>
                  <Text style={styles.reticleHint}>{t('Align barcode inside the box')}</Text>
                </View>

                {/* Camera Quick Controls */}
                <View style={styles.camControls}>
                  <TouchableOpacity
                    onPress={() => setTorch((prev) => !prev)}
                    style={[styles.camPill, torch && { backgroundColor: '#f59e0b' }]}
                  >
                    <ReactIcon
                      icon={torch ? LuFlashlight : LuFlashlightOff}
                      size={16}
                      color="#fff"
                    />
                    <Text style={styles.camPillText}>{torch ? t('Torch On') : t('Torch')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
                    style={styles.camPill}
                  >
                    <ReactIcon icon={LuSwitchCamera} size={16} color="#fff" />
                    <Text style={styles.camPillText}>{t('Flip')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handlePickImageScan} style={styles.camPill}>
                    <ReactIcon icon={LuImage} size={16} color="#fff" />
                    <Text style={styles.camPillText}>{t('From Photo')}</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <View style={styles.permissionBox}>
                <ReactIcon icon={LuCamera} size={42} color="#a1a1aa" />
                <Text style={styles.permTitle}>{t('Camera Permission Needed')}</Text>
                <Text style={styles.permSub}>
                  {t('Allow camera access to scan product barcodes, or upload an image / enter the code below.')}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                  <ThemedButton
                    title={t('Enable Camera')}
                    icon="camera"
                    compact
                    onPress={() => requestPermission()}
                  />
                  <ThemedButton
                    title={t('Scan Image')}
                    variant="secondary"
                    icon="image-outline"
                    compact
                    onPress={handlePickImageScan}
                  />
                </View>
              </View>
            )}
          </View>

          <View style={styles.body}>
            {errorMsg ? (
              <View
                style={[
                  styles.statusBanner,
                  { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder },
                ]}
              >
                <ReactIcon icon={LuCircleAlert} size={16} color={tokens.roseText} />
                <Text style={[styles.statusText, { color: tokens.roseText }]}>{errorMsg}</Text>
              </View>
            ) : null}

            {lastScanned ? (
              <View
                style={[
                  styles.statusBanner,
                  { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder },
                ]}
              >
                <ReactIcon icon={LuCircleCheck} size={16} color={tokens.emeraldText} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.statusText, { color: tokens.emeraldText, fontWeight: '700' }]}>
                    {t('Scanned: {{code}}', { code: lastScanned })}
                  </Text>
                  {matchedProduct && (
                    <Text style={[styles.statusSub, { color: tokens.emeraldText }]}>
                      {matchedProduct.name} • ₹{Number(matchedProduct.sellingPrice || 0).toFixed(2)}
                    </Text>
                  )}
                </View>
              </View>
            ) : null}

            {/* Manual Entry */}
            <Text style={[styles.manualLabel, { color: tokens.textSecondary }]}>
              {t('Or Enter Barcode / SKU Manually')}
            </Text>
            <ManualBarcodeRow
              value={manualCode}
              onChangeText={setManualCode}
              onSubmit={handleManualSubmit}
            />
          </View>
          </KeyboardAwareScrollView>
        </View>
      </KeyboardModalOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    padding: 14,
  },
  sheet: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '100%',
    flexShrink: 1,
  },
  cameraContainer: {
    height: 290,
    backgroundColor: '#09090b',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  reticleOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleBox: {
    width: 220,
    height: 135,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: '#10b981',
  },
  tl: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 8 },
  tr: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 8 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 8 },
  br: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 8 },
  reticleHint: {
    marginTop: 14,
    color: '#e4e4e7',
    fontSize: 11.5,
    fontWeight: '600',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
  },
  camControls: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  camPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(24,24,27,0.82)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  camPillText: {
    color: '#fff',
    fontSize: 11.5,
    fontWeight: '600',
  },
  permissionBox: {
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  permTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  permSub: {
    color: '#a1a1aa',
    fontSize: 12,
    textAlign: 'center',
  },
  body: {
    padding: 14,
    gap: 10,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 12.5,
    flex: 1,
  },
  statusSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  manualLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  manualRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  manualInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
});

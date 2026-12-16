import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Svg, {
  Circle,
  Ellipse,
  G,
  Line,
  Path,
  Polygon,
  Polyline,
  Rect,
} from 'react-native-svg';
import type { IconType } from 'react-icons';
import { FaWhatsapp } from 'react-icons/fa6';
import {
  LuArrowDown,
  LuArrowLeft,
  LuArrowLeftRight,
  LuArrowRight,
  LuArrowUp,
  LuArrowUpDown,
  LuBanknote,
  LuBarcode,
  LuBell,
  LuBookOpen,
  LuBuilding2,
  LuCalculator,
  LuCalendar,
  LuCamera,
  LuChartColumn,
  LuChartLine,
  LuCheck,
  LuChevronDown,
  LuChevronLeft,
  LuChevronRight,
  LuChevronUp,
  LuCircle,
  LuCircleAlert,
  LuCircleArrowDown,
  LuCircleArrowUp,
  LuCircleCheck,
  LuCircleCheckBig,
  LuCircleDot,
  LuCircleMinus,
  LuCirclePlus,
  LuCircleX,
  LuClock,
  LuCloudUpload,
  LuCornerUpLeft,
  LuCreditCard,
  LuDownload,
  LuEye,
  LuEyeOff,
  LuFileCode2,
  LuFileSpreadsheet,
  LuFileText,
  LuFlashlight,
  LuFlashlightOff,
  LuHouse,
  LuImage,
  LuInfo,
  LuLayers,
  LuLayoutGrid,
  LuList,
  LuLock,
  LuLogIn,
  LuLogOut,
  LuMail,
  LuMenu,
  LuMinus,
  LuMoon,
  LuPackage,
  LuPackagePlus,
  LuPalette,
  LuPanelLeftClose,
  LuPen,
  LuPenLine,
  LuPlus,
  LuPrinter,
  LuQrCode,
  LuReceipt,
  LuRefreshCw,
  LuRepeat,
  LuRotateCcw,
  LuSave,
  LuScale,
  LuSearch,
  LuSettings,
  LuShare2,
  LuShield,
  LuShieldCheck,
  LuShoppingBag,
  LuShoppingCart,
  LuSlidersHorizontal,
  LuSmartphone,
  LuSparkles,
  LuSun,
  LuSwitchCamera,
  LuTag,
  LuTrash2,
  LuTrendingDown,
  LuTrendingUp,
  LuTriangleAlert,
  LuUser,
  LuUserPlus,
  LuUsers,
  LuWallet,
  LuX,
  LuZap,
} from 'react-icons/lu';

export const MOBILE_ICON_MAP = {
  add: LuPlus,
  'add-circle-outline': LuCirclePlus,
  'add-outline': LuPlus,
  'alert-circle': LuCircleAlert,
  'alert-circle-outline': LuCircleAlert,
  'analytics-outline': LuChartLine,
  'apps-outline': LuLayoutGrid,
  'arrow-back': LuArrowLeft,
  'arrow-down': LuArrowDown,
  'arrow-down-circle-outline': LuCircleArrowDown,
  'arrow-forward': LuArrowRight,
  'arrow-left': LuArrowLeft,
  'arrow-up': LuArrowUp,
  'arrow-up-circle-outline': LuCircleArrowUp,
  'bag-add-outline': LuPackagePlus,
  'bag-handle-outline': LuShoppingBag,
  'bar-chart-outline': LuChartColumn,
  'barcode-outline': LuBarcode,
  'book-outline': LuBookOpen,
  'business-outline': LuBuilding2,
  'calculator-outline': LuCalculator,
  'calendar-outline': LuCalendar,
  camera: LuCamera,
  'camera-outline': LuCamera,
  'camera-reverse-outline': LuSwitchCamera,
  'card-outline': LuCreditCard,
  'cart-outline': LuShoppingCart,
  'cash-outline': LuBanknote,
  'check-circle': LuCircleCheck,
  checkmark: LuCheck,
  'checkmark-circle': LuCircleCheck,
  'checkmark-circle-outline': LuCircleCheck,
  'checkmark-done-circle-outline': LuCircleCheckBig,
  'chevron-back': LuChevronLeft,
  'chevron-down': LuChevronDown,
  'chevron-forward': LuChevronRight,
  'chevron-up': LuChevronUp,
  clock: LuClock,
  close: LuX,
  'close-circle': LuCircleX,
  'cloud-done-outline': LuCloudUpload,
  'cloud-upload-outline': LuCloudUpload,
  'code-slash-outline': LuFileCode2,
  'color-palette-outline': LuPalette,
  'create-outline': LuPenLine,
  'cube-outline': LuPackage,
  'document-attach-outline': LuFileSpreadsheet,
  'document-outline': LuFileText,
  'document-text-outline': LuFileText,
  'download-outline': LuDownload,
  'edit-2': LuPen,
  eye: LuEye,
  'eye-off': LuEyeOff,
  'eye-outline': LuEye,
  'flash-outline': LuZap,
  flashlight: LuFlashlight,
  'flashlight-outline': LuFlashlightOff,
  'grid-outline': LuLayoutGrid,
  'home-outline': LuHouse,
  'image-outline': LuImage,
  'information-circle': LuInfo,
  'information-circle-outline': LuInfo,
  'layers-outline': LuLayers,
  'list-outline': LuList,
  'lock-closed': LuLock,
  'lock-closed-outline': LuLock,
  'log-in': LuLogIn,
  'log-out-outline': LuLogOut,
  'logo-whatsapp': FaWhatsapp,
  mail: LuMail,
  'menu-outline': LuMenu,
  'moon-outline': LuMoon,
  'notifications-outline': LuBell,
  'options-outline': LuSlidersHorizontal,
  'people-outline': LuUsers,
  'person-add-outline': LuUserPlus,
  'person-outline': LuUser,
  'pricetag-outline': LuTag,
  'print-outline': LuPrinter,
  'qr-code-outline': LuQrCode,
  'radio-button-off': LuCircle,
  'radio-button-on': LuCircleDot,
  'receipt-outline': LuReceipt,
  'refresh-cw': LuRefreshCw,
  'refresh-outline': LuRefreshCw,
  remove: LuMinus,
  'remove-circle-outline': LuCircleMinus,
  'reorder-three-outline': LuPanelLeftClose,
  'repeat-outline': LuRepeat,
  'return-down-back-outline': LuRotateCcw,
  'return-up-back-outline': LuCornerUpLeft,
  'save-outline': LuSave,
  'scale-outline': LuScale,
  search: LuSearch,
  'search-outline': LuSearch,
  'settings-outline': LuSettings,
  'share-outline': LuShare2,
  shield: LuShield,
  'shield-checkmark-outline': LuShieldCheck,
  smartphone: LuSmartphone,
  'sparkles-outline': LuSparkles,
  'sunny-outline': LuSun,
  'swap-horizontal-outline': LuArrowLeftRight,
  'swap-vertical-outline': LuArrowUpDown,
  'time-outline': LuClock,
  'trash-outline': LuTrash2,
  'trending-down': LuTrendingDown,
  'trending-up': LuTrendingUp,
  'trending-up-outline': LuTrendingUp,
  'wallet-outline': LuWallet,
  'warning-outline': LuTriangleAlert,
  x: LuX,
  'x-circle': LuCircleX,
} satisfies Record<string, IconType>;

export type AppIconName = keyof typeof MOBILE_ICON_MAP;
export type IconProp = IconType | AppIconName;

interface ExtractedSvgTree {
  svgAttr: Record<string, string | undefined>;
  children: React.ReactNode;
}

const iconTreeCache = new WeakMap<IconType, ExtractedSvgTree>();

const SVG_ELEMENT_MAP: Record<string, React.ComponentType<Record<string, unknown>>> = {
  path: Path as unknown as React.ComponentType<Record<string, unknown>>,
  circle: Circle as unknown as React.ComponentType<Record<string, unknown>>,
  rect: Rect as unknown as React.ComponentType<Record<string, unknown>>,
  line: Line as unknown as React.ComponentType<Record<string, unknown>>,
  polyline: Polyline as unknown as React.ComponentType<Record<string, unknown>>,
  polygon: Polygon as unknown as React.ComponentType<Record<string, unknown>>,
  ellipse: Ellipse as unknown as React.ComponentType<Record<string, unknown>>,
  g: G as unknown as React.ComponentType<Record<string, unknown>>,
};

function resolveIconComponent(icon: IconProp): IconType {
  if (typeof icon === 'function') return icon;
  return MOBILE_ICON_MAP[icon] || LuCircle;
}

function extractReactIconTree(iconComp: IconType): ExtractedSvgTree {
  const cached = iconTreeCache.get(iconComp);
  if (cached) return cached;

  const raw = iconComp({});
  let extracted: ExtractedSvgTree = { svgAttr: {}, children: null };
  if (React.isValidElement<{ attr?: Record<string, string>; children?: React.ReactNode }>(raw)) {
    extracted = {
      svgAttr: raw.props?.attr || {},
      children: raw.props?.children ?? null,
    };
  }
  iconTreeCache.set(iconComp, extracted);
  return extracted;
}

function resolveColorAttr(value: unknown, currentColor: string, fallback?: string): string | undefined {
  if (value === 'currentColor') return currentColor;
  if (typeof value === 'string') return value;
  return fallback;
}

interface InheritedSvgStyle {
  currentColor: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: string | number;
  strokeLinecap?: 'butt' | 'round' | 'square';
  strokeLinejoin?: 'miter' | 'round' | 'bevel';
}

function renderSvgNode(
  node: React.ReactNode,
  inherited: InheritedSvgStyle,
  keyPrefix: string
): React.ReactNode {
  if (node == null || typeof node === 'boolean') return null;
  if (Array.isArray(node)) {
    return node.map((child, idx) => renderSvgNode(child, inherited, `${keyPrefix}-${idx}`));
  }
  if (!React.isValidElement<Record<string, unknown>>(node)) return null;

  const tagName = typeof node.type === 'string' ? node.type : '';
  const NativeSvgComponent = SVG_ELEMENT_MAP[tagName];
  if (!NativeSvgComponent) return null;

  const { children, fill, stroke, strokeWidth, strokeLinecap, strokeLinejoin, ...restProps } =
    node.props || {};

  const childProps: Record<string, unknown> = {
    ...restProps,
    fill: resolveColorAttr(fill, inherited.currentColor, inherited.fill),
    stroke: resolveColorAttr(stroke, inherited.currentColor, inherited.stroke),
    strokeWidth: strokeWidth ?? inherited.strokeWidth,
    strokeLinecap: (strokeLinecap as InheritedSvgStyle['strokeLinecap']) ?? inherited.strokeLinecap,
    strokeLinejoin: (strokeLinejoin as InheritedSvgStyle['strokeLinejoin']) ?? inherited.strokeLinejoin,
  };

  const hasChildren =
    children !== undefined &&
    children !== null &&
    (!Array.isArray(children) || children.length > 0);

  return (
    <NativeSvgComponent key={node.key ?? keyPrefix} {...childProps}>
      {hasChildren ? renderSvgNode(children as React.ReactNode, inherited, `${keyPrefix}-c`) : null}
    </NativeSvgComponent>
  );
}

/**
 * Renders any `react-icons` SVG icon natively on Android, iOS, and Web via `react-native-svg`.
 */
export function ReactIcon({
  icon,
  size = 18,
  color = '#18181b',
  strokeWidth,
  style,
}: {
  icon: IconProp;
  size?: number;
  color?: string;
  strokeWidth?: number | string;
  style?: StyleProp<ViewStyle>;
}) {
  const iconComp = resolveIconComponent(icon);
  const { svgAttr, children } = extractReactIconTree(iconComp);

  const svgFill = resolveColorAttr(svgAttr.fill ?? 'currentColor', color, color);
  const hasExplicitZeroStroke =
    strokeWidth === 0 ||
    strokeWidth === '0' ||
    svgAttr.strokeWidth === '0' ||
    (!svgAttr.stroke && !svgAttr.strokeWidth);
  const svgStroke = hasExplicitZeroStroke
    ? 'none'
    : resolveColorAttr(svgAttr.stroke ?? 'currentColor', color, color);
  const svgStrokeWidth = strokeWidth ?? svgAttr.strokeWidth ?? (hasExplicitZeroStroke ? 0 : 2);
  const svgStrokeLinecap = (svgAttr.strokeLinecap as InheritedSvgStyle['strokeLinecap']) || undefined;
  const svgStrokeLinejoin = (svgAttr.strokeLinejoin as InheritedSvgStyle['strokeLinejoin']) || undefined;

  return (
    <Svg
      width={size}
      height={size}
      viewBox={svgAttr.viewBox || '0 0 24 24'}
      fill={svgFill}
      stroke={svgStroke}
      strokeWidth={svgStrokeWidth}
      strokeLinecap={svgStrokeLinecap}
      strokeLinejoin={svgStrokeLinejoin}
      style={style}
    >
      {renderSvgNode(
        children,
        {
          currentColor: color,
          fill: svgFill,
          stroke: svgStroke,
          strokeWidth: svgStrokeWidth,
          strokeLinecap: svgStrokeLinecap,
          strokeLinejoin: svgStrokeLinejoin,
        },
        'ri'
      )}
    </Svg>
  );
}

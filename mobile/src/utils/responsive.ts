import { useMemo } from 'react';
import { StyleProp, ViewStyle, useWindowDimensions } from 'react-native';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  isLandscape: boolean;
  isSmallPhone: boolean;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isLargeDesktop: boolean;
  isTabletOrDesktop: boolean;
  paddingX: number;
  contentMaxWidth: number;
  modalMaxWidth: number | undefined;
  modalWideMaxWidth: number | undefined;
  colsFor: (mobile: number, tablet?: number, desktop?: number, largeDesktop?: number) => number;
  modalCardStyle: (wide?: boolean) => ViewStyle;
}

export function getResponsiveMetrics(width: number, height: number): ResponsiveMetrics {
  const safeW = Math.max(320, width || 390);
  const safeH = Math.max(480, height || 844);
  const isLandscape = safeW > safeH;
  const isSmallPhone = safeW < 380;
  const isMobile = safeW < 768;
  const isTablet = safeW >= 768 && safeW < 1024;
  const isDesktop = safeW >= 1024;
  const isLargeDesktop = safeW >= 1280;
  const isTabletOrDesktop = safeW >= 768;

  const paddingX = isDesktop ? 22 : isTablet ? 16 : isSmallPhone ? 10 : 12;
  const contentMaxWidth = isLargeDesktop ? 1320 : 1180;
  const modalMaxWidth = isTabletOrDesktop ? (isDesktop ? 580 : 540) : undefined;
  const modalWideMaxWidth = isTabletOrDesktop ? (isDesktop ? 860 : 700) : undefined;

  const colsFor = (
    mobile: number,
    tablet = mobile,
    desktop = tablet,
    largeDesktop = desktop
  ) => {
    if (isLargeDesktop) return largeDesktop;
    if (isDesktop) return desktop;
    if (isTablet) return tablet;
    return mobile;
  };

  const modalCardStyle = (wide = false): ViewStyle => {
    const maxW = wide ? modalWideMaxWidth : modalMaxWidth;
    if (!maxW) {
      return { width: '100%' };
    }
    return {
      width: '100%',
      maxWidth: maxW,
      alignSelf: 'center',
    };
  };

  return {
    width: safeW,
    height: safeH,
    isLandscape,
    isSmallPhone,
    isMobile,
    isTablet,
    isDesktop,
    isLargeDesktop,
    isTabletOrDesktop,
    paddingX,
    contentMaxWidth,
    modalMaxWidth,
    modalWideMaxWidth,
    colsFor,
    modalCardStyle,
  };
}

export function useResponsive(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();
  return useMemo(() => getResponsiveMetrics(width, height), [width, height]);
}

export function centeredContentStyle(
  responsive: ResponsiveMetrics,
  maxWidth = responsive.contentMaxWidth
): StyleProp<ViewStyle> {
  if (!responsive.isTabletOrDesktop) {
    return { width: '100%' };
  }
  return {
    width: '100%',
    maxWidth,
    alignSelf: 'center',
  };
}

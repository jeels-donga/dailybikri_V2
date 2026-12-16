import React, { useEffect, useRef } from 'react';
import { Animated, DimensionValue, Easing, Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { Card, ResponsiveGrid } from './UIPrimitives';

export function useSkeletonPulse() {
  const opacity = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(opacity, {
          toValue: 0.45,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: Platform.OS !== 'web',
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return opacity;
}

export function SkeletonBone({
  width = '100%',
  height = 14,
  borderRadius = 8,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const opacity = useSkeletonPulse();
  const bg = tokens.isDark ? '#272732' : '#e5e7eb';

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: bg,
          opacity,
        },
        style,
      ]}
    />
  );
}

export function SkeletonKpiRow({
  count = 4,
  columns,
}: {
  count?: number;
  columns?: number;
}) {
  const r = useResponsive();
  const cols = columns ?? r.colsFor(2, 4, 4);
  return (
    <ResponsiveGrid columns={cols} gap={8}>
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} style={{ padding: 12, gap: 8 }}>
          <SkeletonBone width="65%" height={10} borderRadius={5} />
          <SkeletonBone width="80%" height={20} borderRadius={6} />
        </Card>
      ))}
    </ResponsiveGrid>
  );
}

export function SkeletonFilterCard({ chips = 4 }: { chips?: number }) {
  return (
    <Card style={{ gap: 10 }}>
      <SkeletonBone width="100%" height={38} borderRadius={10} />
      {chips > 0 && (
        <View style={styles.chipRow}>
          {Array.from({ length: chips }).map((_, idx) => (
            <SkeletonBone key={idx} width={72} height={28} borderRadius={999} />
          ))}
        </View>
      )}
    </Card>
  );
}

export function SkeletonCardList({
  count = 6,
  columns,
}: {
  count?: number;
  columns?: number;
}) {
  const r = useResponsive();
  const { tokens } = useTheme();
  const cols = columns ?? r.colsFor(1, 2, 2, 3);
  return (
    <ResponsiveGrid columns={cols} gap={10}>
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, gap: 6 }}>
              <SkeletonBone width="70%" height={14} borderRadius={6} />
              <SkeletonBone width="45%" height={11} borderRadius={5} />
            </View>
            <SkeletonBone width={62} height={22} borderRadius={999} />
          </View>
          <View
            style={[
              styles.innerBox,
              { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
            ]}
          >
            <View style={styles.rowBetween}>
              <SkeletonBone width="38%" height={11} borderRadius={5} />
              <SkeletonBone width="32%" height={14} borderRadius={5} />
            </View>
          </View>
          <View style={[styles.rowBetween, { paddingTop: 2 }]}>
            <SkeletonBone width={84} height={26} borderRadius={8} />
            <SkeletonBone width={68} height={26} borderRadius={8} />
          </View>
        </Card>
      ))}
    </ResponsiveGrid>
  );
}

export function SkeletonLedgerList({ count = 5 }: { count?: number }) {
  return (
    <View style={{ gap: 8 }}>
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} style={{ gap: 8, padding: 12 }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, gap: 6, paddingRight: 10 }}>
              <View style={styles.chipRow}>
                <SkeletonBone width={56} height={18} borderRadius={6} />
                <SkeletonBone width={76} height={12} borderRadius={5} />
              </View>
              <SkeletonBone width="80%" height={13} borderRadius={6} />
            </View>
            <View style={{ alignItems: 'flex-end', gap: 5 }}>
              <SkeletonBone width={68} height={15} borderRadius={6} />
              <SkeletonBone width={56} height={10} borderRadius={4} />
            </View>
          </View>
        </Card>
      ))}
    </View>
  );
}

export function SkeletonUnitChips({ count = 4 }: { count?: number }) {
  return (
    <View style={[styles.chipRow, { flexWrap: 'wrap', paddingVertical: 4 }]}>
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonBone key={idx} width={110} height={28} borderRadius={8} />
      ))}
    </View>
  );
}

export function SkeletonPageContainer({
  children,
  maxWidth,
}: {
  children: React.ReactNode;
  maxWidth?: number;
}) {
  const r = useResponsive();
  return (
    <View
      style={[
        { gap: 10, paddingTop: 10, paddingBottom: 24, paddingHorizontal: r.paddingX },
        centeredContentStyle(r, maxWidth),
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  innerBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
});

import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TabId } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { Card, ResponsiveGrid } from './UIPrimitives';
import {
  SkeletonBone,
  SkeletonCardList,
  SkeletonFilterCard,
  SkeletonKpiRow,
  SkeletonLedgerList,
  SkeletonPageContainer,
} from './Skeleton';

export function MobilePosSkeleton() {
  const r = useResponsive();
  const isSplitPos = r.isTabletOrDesktop;
  const catalogCols = r.isTabletOrDesktop
    ? r.colsFor(2, 2, 3, 4)
    : r.colsFor(2, 3, 3, 4);

  return (
    <View style={{ flex: 1 }}>
      {!isSplitPos && (
        <View style={[styles.posSwitch, { paddingHorizontal: r.paddingX }]}>
          <SkeletonBone width="48%" height={36} borderRadius={10} />
          <SkeletonBone width="48%" height={36} borderRadius={10} />
        </View>
      )}
      <View style={[styles.posSplit, !isSplitPos && { flexDirection: 'column' }]}>
        <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
          <View style={[styles.posSearchRow, { paddingHorizontal: r.paddingX }]}>
            <SkeletonBone width="82%" height={42} borderRadius={10} />
            <SkeletonBone width={44} height={42} borderRadius={10} />
          </View>
          <View style={[styles.rowWrap, { paddingHorizontal: r.paddingX }]}>
            {Array.from({ length: 5 }).map((_, idx) => (
              <SkeletonBone key={idx} width={68} height={28} borderRadius={999} />
            ))}
          </View>
          <View style={{ paddingHorizontal: r.paddingX }}>
            <ResponsiveGrid columns={catalogCols} gap={8}>
              {Array.from({ length: isSplitPos ? 9 : 6 }).map((_, idx) => (
                <Card key={idx} style={{ padding: 10, gap: 8 }}>
                  <View style={styles.rowBetween}>
                    <SkeletonBone width="68%" height={13} borderRadius={5} />
                    <SkeletonBone width={38} height={18} borderRadius={999} />
                  </View>
                  <SkeletonBone width="45%" height={11} borderRadius={5} />
                  <View style={styles.rowBetween}>
                    <SkeletonBone width={54} height={15} borderRadius={5} />
                    <SkeletonBone width={42} height={24} borderRadius={7} />
                  </View>
                </Card>
              ))}
            </ResponsiveGrid>
          </View>
        </View>

        {isSplitPos && (
          <View style={{ width: r.isLargeDesktop ? 400 : 340, paddingRight: r.paddingX }}>
            <Card style={{ flex: 1, justifyContent: 'space-between', gap: 14 }}>
              <View style={{ gap: 10 }}>
                <SkeletonBone width="100%" height={40} borderRadius={10} />
                <SkeletonLedgerList count={3} />
              </View>
              <View style={{ gap: 10 }}>
                <SkeletonBone width="100%" height={1} borderRadius={1} />
                <View style={styles.rowBetween}>
                  <SkeletonBone width={80} height={14} borderRadius={5} />
                  <SkeletonBone width={90} height={20} borderRadius={6} />
                </View>
                <SkeletonBone width="100%" height={44} borderRadius={12} />
              </View>
            </Card>
          </View>
        )}
      </View>
    </View>
  );
}

export function MobileDashboardSkeleton() {
  const r = useResponsive();
  return (
    <SkeletonPageContainer>
      <SkeletonFilterCard chips={5} />
      <SkeletonKpiRow count={6} columns={r.colsFor(2, 3, 6)} />
      <ResponsiveGrid columns={r.colsFor(2, 4, 4)} gap={8}>
        {Array.from({ length: 4 }).map((_, idx) => (
          <Card key={idx} style={{ padding: 10, gap: 6 }}>
            <SkeletonBone width="55%" height={10} borderRadius={4} />
            <SkeletonBone width="75%" height={16} borderRadius={5} />
          </Card>
        ))}
      </ResponsiveGrid>
      <ResponsiveGrid columns={r.colsFor(1, 2, 2)} gap={10}>
        <Card style={{ gap: 10 }}>
          <SkeletonBone width={140} height={16} borderRadius={6} />
          <SkeletonLedgerList count={4} />
        </Card>
        <Card style={{ gap: 10 }}>
          <SkeletonBone width={140} height={16} borderRadius={6} />
          <SkeletonLedgerList count={4} />
        </Card>
      </ResponsiveGrid>
    </SkeletonPageContainer>
  );
}

export function MobileFormEntrySkeleton() {
  const r = useResponsive();
  return (
    <SkeletonPageContainer>
      <Card style={{ gap: 12 }}>
        <ResponsiveGrid columns={r.colsFor(1, 2, 2)} gap={10}>
          {Array.from({ length: 4 }).map((_, idx) => (
            <View key={idx} style={{ gap: 6 }}>
              <SkeletonBone width={90} height={11} borderRadius={4} />
              <SkeletonBone width="100%" height={40} borderRadius={10} />
            </View>
          ))}
        </ResponsiveGrid>
      </Card>
      <Card style={{ gap: 10 }}>
        <SkeletonBone width="100%" height={40} borderRadius={10} />
        <SkeletonLedgerList count={3} />
      </Card>
      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <SkeletonBone width={100} height={15} borderRadius={5} />
          <SkeletonBone width={96} height={20} borderRadius={6} />
        </View>
        <SkeletonBone width="100%" height={44} borderRadius={12} />
      </Card>
    </SkeletonPageContainer>
  );
}

export function MobileSplitLedgerSkeleton({ withKpis = false }: { withKpis?: boolean }) {
  const r = useResponsive();
  return (
    <SkeletonPageContainer>
      {withKpis && <SkeletonKpiRow count={4} columns={r.colsFor(2, 4, 4)} />}
      <ResponsiveGrid columns={r.colsFor(1, 2, 2)} gap={10}>
        <Card style={{ gap: 10 }}>
          <SkeletonBone width="100%" height={38} borderRadius={10} />
          <SkeletonLedgerList count={5} />
        </Card>
        <Card style={{ gap: 10 }}>
          <View style={styles.rowBetween}>
            <SkeletonBone width={140} height={18} borderRadius={6} />
            <SkeletonBone width={84} height={28} borderRadius={8} />
          </View>
          <SkeletonBone width="100%" height={68} borderRadius={12} />
          <SkeletonLedgerList count={4} />
        </Card>
      </ResponsiveGrid>
    </SkeletonPageContainer>
  );
}

export function MobileSubscriptionSkeleton() {
  const r = useResponsive();
  return (
    <SkeletonPageContainer>
      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <SkeletonBone width={110} height={22} borderRadius={999} />
          <SkeletonBone width={84} height={22} borderRadius={999} />
        </View>
        <SkeletonBone width="60%" height={20} borderRadius={6} />
        <SkeletonBone width="85%" height={13} borderRadius={5} />
      </Card>
      <ResponsiveGrid columns={r.colsFor(1, 1, 3)} gap={10}>
        {Array.from({ length: 3 }).map((_, idx) => (
          <Card key={idx} style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <SkeletonBone width={100} height={16} borderRadius={6} />
              <SkeletonBone width={64} height={20} borderRadius={999} />
            </View>
            <SkeletonBone width={110} height={26} borderRadius={6} />
            <SkeletonBone width="100%" height={12} borderRadius={5} />
            <SkeletonBone width="80%" height={12} borderRadius={5} />
            <SkeletonBone width="100%" height={40} borderRadius={10} />
          </Card>
        ))}
      </ResponsiveGrid>
    </SkeletonPageContainer>
  );
}

export function MobileSettingsSkeleton() {
  const r = useResponsive();
  return (
    <SkeletonPageContainer maxWidth={960}>
      {Array.from({ length: 3 }).map((_, idx) => (
        <Card key={idx} style={{ gap: 12 }}>
          <SkeletonBone width={160} height={17} borderRadius={6} />
          <ResponsiveGrid columns={r.colsFor(1, 2, 2)} gap={10}>
            {Array.from({ length: 4 }).map((__, fIdx) => (
              <View key={fIdx} style={{ gap: 6 }}>
                <SkeletonBone width={88} height={11} borderRadius={4} />
                <SkeletonBone width="100%" height={40} borderRadius={10} />
              </View>
            ))}
          </ResponsiveGrid>
        </Card>
      ))}
    </SkeletonPageContainer>
  );
}

export function MobileListScreenSkeleton({
  kpiCount = 4,
  kpiCols,
  cardCols,
  chips = 4,
}: {
  kpiCount?: number;
  kpiCols?: number;
  cardCols?: number;
  chips?: number;
}) {
  const r = useResponsive();
  return (
    <SkeletonPageContainer>
      {kpiCount > 0 && (
        <SkeletonKpiRow
          count={kpiCount}
          columns={kpiCols ?? r.colsFor(2, Math.min(4, kpiCount), Math.min(5, kpiCount))}
        />
      )}
      <SkeletonFilterCard chips={chips} />
      <SkeletonCardList count={6} columns={cardCols ?? r.colsFor(1, 2, 2, 3)} />
    </SkeletonPageContainer>
  );
}

export function MobileScreenSkeleton({ tab = 'pos' }: { tab?: TabId }) {
  const r = useResponsive();
  let inner: React.ReactNode;
  switch (tab) {
    case 'pos':
      return <MobilePosSkeleton />;
    case 'dashboard':
      inner = <MobileDashboardSkeleton />;
      break;
    case 'add-sale':
    case 'purchase-entry':
    case 'sell-return':
    case 'purchase-return':
      inner = <MobileFormEntrySkeleton />;
      break;
    case 'khata':
    case 'supplier-ledger':
    case 'rojgar-ledger':
    case 'purchase-payment':
      inner = <MobileSplitLedgerSkeleton withKpis={tab === 'purchase-payment'} />;
      break;
    case 'subscription':
      inner = <MobileSubscriptionSkeleton />;
      break;
    case 'settings':
      inner = <MobileSettingsSkeleton />;
      break;
    case 'bank-accounts':
    case 'upi-accounts':
    case 'expense-categories':
      inner = (
        <MobileListScreenSkeleton
          kpiCount={3}
          kpiCols={r.colsFor(1, 3, 3)}
          cardCols={r.colsFor(1, 2, 2, 3)}
          chips={3}
        />
      );
      break;
    case 'staff':
      inner = (
        <MobileListScreenSkeleton
          kpiCount={5}
          kpiCols={r.colsFor(2, 3, 5)}
          cardCols={r.colsFor(1, 2, 2)}
          chips={4}
        />
      );
      break;
    default:
      inner = <MobileListScreenSkeleton kpiCount={4} chips={4} />;
      break;
  }

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
      {inner}
    </ScrollView>
  );
}

export function MobileAppShellSkeleton({ tab = 'pos' }: { tab?: TabId }) {
  const { tokens } = useTheme();
  const r = useResponsive();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: tokens.bg }}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {r.isTabletOrDesktop && (
          <View
            style={{
              width: 63,
              backgroundColor: tokens.card,
              borderRightWidth: 1,
              borderRightColor: tokens.border,
              paddingVertical: 14,
              alignItems: 'center',
              gap: 14,
            }}
          >
            <SkeletonBone width={32} height={32} borderRadius={8} />
            {Array.from({ length: 8 }).map((_, idx) => (
              <SkeletonBone key={idx} width={38} height={34} borderRadius={8} />
            ))}
          </View>
        )}

        <View style={{ flex: 1, minWidth: 0 }}>
          <View
            style={[
              styles.header,
              {
                backgroundColor: tokens.card,
                borderBottomColor: tokens.border,
                paddingHorizontal: r.isDesktop ? 24 : 12,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              {!r.isTabletOrDesktop && <SkeletonBone width={32} height={32} borderRadius={8} />}
              <View style={{ gap: 5, flex: 1 }}>
                <SkeletonBone width={140} height={15} borderRadius={5} />
                <SkeletonBone width={190} height={11} borderRadius={4} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <SkeletonBone width={68} height={28} borderRadius={999} />
              <SkeletonBone width={30} height={30} borderRadius={999} />
              <SkeletonBone width={30} height={30} borderRadius={999} />
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <MobileScreenSkeleton tab={tab} />
          </View>

          {!r.isTabletOrDesktop && (
            <View
              style={[
                styles.bottomBar,
                { backgroundColor: tokens.card, borderTopColor: tokens.border },
              ]}
            >
              {Array.from({ length: 5 }).map((_, idx) => (
                <View key={idx} style={{ alignItems: 'center', gap: 4 }}>
                  <SkeletonBone width={24} height={24} borderRadius={6} />
                  <SkeletonBone width={36} height={9} borderRadius={4} />
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

export function MobileAuthScreenSkeleton() {
  const { tokens } = useTheme();
  const r = useResponsive();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tokens.bg, justifyContent: 'center', padding: 16 }}>
      <View style={[{ gap: 16 }, centeredContentStyle(r, 380)]}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          <SkeletonBone width={140} height={38} borderRadius={12} />
          <SkeletonBone width={180} height={13} borderRadius={5} />
        </View>
        <Card style={{ gap: 14, padding: 18 }}>
          <View style={{ gap: 6 }}>
            <SkeletonBone width={90} height={11} borderRadius={4} />
            <SkeletonBone width="100%" height={42} borderRadius={10} />
          </View>
          <View style={{ gap: 6 }}>
            <SkeletonBone width={80} height={11} borderRadius={4} />
            <SkeletonBone width="100%" height={42} borderRadius={10} />
          </View>
          <SkeletonBone width="100%" height={44} borderRadius={12} />
        </Card>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  posSwitch: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  posSplit: {
    flex: 1,
    flexDirection: 'row',
    paddingTop: 8,
    gap: 10,
  },
  posSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  header: {
    height: 60,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bottomBar: {
    height: 58,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 10,
  },
});

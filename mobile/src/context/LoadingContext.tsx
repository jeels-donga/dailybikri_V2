import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, ActivityIndicator } from 'react-native';
import { subscribeLoading } from '../services/api';
import { useTheme } from './ThemeContext';
import { useTranslation } from './LanguageContext';
import { useResponsive } from '../utils/responsive';

interface LoadingStateValue {
  isLoading: boolean;
  activeRequests: number;
}

interface LoadingActionsValue {
  startLoading: () => void;
  stopLoading: () => void;
}

interface LoadingContextValue extends LoadingStateValue, LoadingActionsValue {}

// Split state and actions so consumers that only need startLoading/stopLoading
// do not re-render every time the active request count changes.
const LoadingStateContext = createContext<LoadingStateValue>({
  isLoading: false,
  activeRequests: 0,
});
const LoadingActionsContext = createContext<LoadingActionsValue>({
  startLoading: () => {},
  stopLoading: () => {},
});

export const useLoadingState = () => useContext(LoadingStateContext);
export const useLoadingActions = () => useContext(LoadingActionsContext);
export const useLoading = (): LoadingContextValue => {
  const state = useContext(LoadingStateContext);
  const actions = useContext(LoadingActionsContext);
  return useMemo(() => ({ ...state, ...actions }), [state, actions]);
};

export function LoadingProvider({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { width, isTabletOrDesktop } = useResponsive();
  const [activeRequests, setActiveRequests] = useState(0);
  const [progressVisible, setProgressVisible] = useState(false);
  const activeCountRef = useRef(0);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animVal = useRef(new Animated.Value(0)).current;

  const startLoading = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    activeCountRef.current += 1;
    setActiveRequests(activeCountRef.current);
    setProgressVisible(true);
  }, []);

  const stopLoading = useCallback(() => {
    activeCountRef.current = Math.max(0, activeCountRef.current - 1);
    setActiveRequests(activeCountRef.current);
    if (activeCountRef.current === 0) {
      hideTimerRef.current = setTimeout(() => {
        if (activeCountRef.current === 0) {
          setProgressVisible(false);
        }
      }, 350);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeLoading((delta) => {
      if (delta === 1) startLoading();
      else stopLoading();
    });
    return () => {
      unsubscribe();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!progressVisible) return;
    animVal.setValue(0);
    const loop = Animated.loop(
      Animated.timing(animVal, {
        toValue: 1,
        duration: 1200,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [progressVisible, animVal]);

  const translateX = animVal.interpolate({
    inputRange: [0, 1],
    outputRange: [-180, Math.max(420, width + 40)],
  });

  const loadingState = useMemo<LoadingStateValue>(
    () => ({ isLoading: activeRequests > 0, activeRequests }),
    [activeRequests]
  );
  const loadingActions = useMemo<LoadingActionsValue>(
    () => ({ startLoading, stopLoading }),
    [startLoading, stopLoading]
  );

  return (
    <LoadingStateContext.Provider value={loadingState}>
      <LoadingActionsContext.Provider value={loadingActions}>
      <View style={{ flex: 1 }}>
        {children}

        {progressVisible && (
          <View
            pointerEvents="none"
            style={[styles.progressTrack, { backgroundColor: tokens.palette.accentSoft }]}
          >
            <Animated.View
              style={[
                styles.progressBar,
                {
                  backgroundColor: tokens.palette.accent,
                  transform: [{ translateX }],
                },
              ]}
            />
          </View>
        )}

        {progressVisible && activeRequests > 0 && (
          <View
            pointerEvents="none"
            style={[styles.pillWrap, { bottom: isTabletOrDesktop ? 18 : 76 }]}
          >
            <View
              style={[
                styles.pill,
                {
                  backgroundColor: tokens.palette.accent,
                  borderColor: tokens.palette.accentBorder,
                },
              ]}
            >
              <ActivityIndicator size="small" color={tokens.palette.accentFg} />
              <Text style={[styles.pillText, { color: tokens.palette.accentFg }]}>{t('Updating...')}</Text>
              {activeRequests > 1 && (
                <View style={styles.badge}>
                  <Text style={[styles.badgeText, { color: tokens.palette.accentFg }]}>
                    {activeRequests}
                  </Text>
                </View>
              )}
            </View>
          </View>
        )}
      </View>
      </LoadingActionsContext.Provider>
    </LoadingStateContext.Provider>
  );
}

const styles = StyleSheet.create({
  progressTrack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    overflow: 'hidden',
    zIndex: 999,
  },
  progressBar: {
    width: 160,
    height: 3,
    borderRadius: 2,
  },
  pillWrap: {
    position: 'absolute',
    bottom: 76,
    right: 14,
    zIndex: 999,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 5,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
});

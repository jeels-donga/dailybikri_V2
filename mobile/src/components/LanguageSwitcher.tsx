import React, { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LuCheck, LuChevronDown, LuGlobe } from 'react-icons/lu';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { ReactIcon } from './ReactIcon';
import type { AppLanguage } from '../types';

export interface LanguageSwitcherProps {
  variant?: 'dropdown' | 'segmented';
  onChange?: (lang: AppLanguage) => void;
  dropdownTop?: number;
  dropdownRight?: number;
}

export default function LanguageSwitcher({
  variant = 'dropdown',
  onChange,
  dropdownTop,
  dropdownRight = 12,
}: LanguageSwitcherProps) {
  const { language, languageOption, languages, setLanguage, t } = useLanguage();
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  const webRobotoStyle = Platform.OS === 'web' ? { fontFamily: "'Roboto', sans-serif" } : undefined;

  const handleSelect = (code: AppLanguage) => {
    setOpen(false);
    if (onChange) {
      onChange(code);
    } else {
      setLanguage(code, { persistLocal: true, source: 'user' });
    }
  };

  if (variant === 'segmented') {
    return (
      <View
        style={[
          styles.segmentedWrap,
          {
            backgroundColor: tokens.cardSecondary,
            borderColor: tokens.border,
          },
        ]}
      >
        {languages.map((opt) => {
          const active = opt.code === language;
          return (
            <TouchableOpacity
              key={opt.code}
              activeOpacity={0.8}
              onPress={() => handleSelect(opt.code)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[
                styles.segmentedBtn,
                active && { backgroundColor: tokens.palette.accent },
              ]}
            >
              <Text
                style={[
                  webRobotoStyle,
                  styles.segmentedText,
                  { color: active ? tokens.palette.accentFg : tokens.textSecondary },
                ]}
              >
                {opt.nativeName}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() => setOpen(true)}
        accessibilityLabel={t('Select language')}
        accessibilityRole="button"
        style={[
          styles.headerTrigger,
          {
            backgroundColor: tokens.isDark ? 'transparent' : tokens.card,
            borderColor: tokens.border,
          },
        ]}
      >
        <ReactIcon icon={LuGlobe} size={15} color={tokens.textMuted} />
        <Text
          style={[
            webRobotoStyle,
            styles.headerTriggerText,
            { color: tokens.textSecondary },
          ]}
        >
          {languageOption.shortLabel}
        </Text>
        <ReactIcon icon={LuChevronDown} size={13} color={tokens.textMuted} />
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View
            style={[
              styles.dropdownCard,
              {
                top: dropdownTop ?? insets.top + 62,
                right: dropdownRight,
                backgroundColor: tokens.card,
                borderColor: tokens.border,
              },
            ]}
          >
            {languages.map((opt) => {
              const active = opt.code === language;
              return (
                <TouchableOpacity
                  key={opt.code}
                  activeOpacity={0.78}
                  onPress={() => handleSelect(opt.code)}
                  style={[
                    styles.dropdownItem,
                    active && { backgroundColor: tokens.palette.accentSoft },
                  ]}
                >
                  <View style={styles.dropdownItemLeft}>
                    <Text
                      style={[
                        webRobotoStyle,
                        styles.dropdownCode,
                        { color: active ? tokens.palette.accent : tokens.textMuted },
                      ]}
                    >
                      {opt.shortLabel}
                    </Text>
                    <Text
                      style={[
                        webRobotoStyle,
                        styles.dropdownLabel,
                        {
                          color: active ? tokens.palette.accent : tokens.text,
                          fontWeight: active ? '600' : '500',
                        },
                      ]}
                    >
                      {opt.nativeName}
                    </Text>
                  </View>
                  {active ? (
                    <ReactIcon icon={LuCheck} size={15} color={tokens.palette.accent} />
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  segmentedWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 3,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  segmentedBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  segmentedText: {
    fontSize: 12,
    fontWeight: '600',
  },
  headerTrigger: {
    height: 30,
    paddingHorizontal: 9,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  headerTriggerText: {
    fontSize: 11,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.16)',
  },
  dropdownCard: {
    position: 'absolute',
    width: 176,
    borderRadius: 14,
    borderWidth: 1,
    padding: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 8,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 10,
  },
  dropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dropdownCode: {
    width: 22,
    fontSize: 11,
    fontWeight: '700',
  },
  dropdownLabel: {
    fontSize: 13,
  },
});

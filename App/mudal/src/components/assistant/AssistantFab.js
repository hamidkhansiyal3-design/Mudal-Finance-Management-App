import React, { useEffect, useRef } from 'react';
import { Animated, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useThemeStore from '../../store/themeStore';
import useAssistantStore from '../../store/assistantStore';
import useAuthStore from '../../store/authStore';

const TAB_BAR_HEIGHT = 49; // default React Navigation bottom-tab height (without the safe-area inset)

// Floating "ask Mudal" button. Same rounded-square shape as the app's other FABs,
// in the brand lime so it reads as the assistant rather than an "add" button.
const AssistantFab = () => {
  const { colors } = useThemeStore();
  const insets = useSafeAreaInsets();
  const token = useAuthStore((s) => s.token);
  const isOpen = useAssistantStore((s) => s.isOpen);
  const fabHidden = useAssistantStore((s) => s.fabHidden);
  const open = useAssistantStore((s) => s.open);

  const visible = !!token && !isOpen && !fabHidden;
  const scale = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(scale, { toValue: visible ? 1 : 0, friction: 6, tension: 120, useNativeDriver: true }).start();
  }, [visible]);

  const styles = getStyles(colors);

  return (
    <Animated.View
      pointerEvents={visible ? 'box-none' : 'none'}
      style={[styles.wrap, { bottom: insets.bottom + TAB_BAR_HEIGHT + 16, transform: [{ scale }], opacity: scale }]}
    >
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={open}
        style={styles.fab}
        accessibilityRole="button"
        accessibilityLabel="Open Mudal assistant"
      >
        <Ionicons name="sparkles" size={26} color={colors.textOnPrimary} />
      </TouchableOpacity>
    </Animated.View>
  );
};

const getStyles = (colors) =>
  StyleSheet.create({
    wrap: { position: 'absolute', right: 20, zIndex: 50 },
    fab: {
      width: 56,
      height: 56,
      borderRadius: 18,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.primaryDeep,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.3,
      shadowRadius: 12,
      elevation: 8,
    },
  });

export default AssistantFab;

import React, { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import useAuthStore from '../src/store/authStore';
import useThemeStore from '../src/store/themeStore';
import '../src/utils/webAlert';

export default function RootLayout() {
  const { colors, isDarkMode } = useThemeStore();
  const styles = getStyles(colors);
  const token = useAuthStore((s) => s.token);
  const isCheckingAuth = useAuthStore((s) => s.isCheckingAuth);
  const initialize = useAuthStore((s) => s.initialize);
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    if (isCheckingAuth) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!token && !inAuthGroup) {
      router.replace('/welcome');
    } else if (token && inAuthGroup) {
      router.replace('/');
    }
  }, [token, isCheckingAuth, segments]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style={isDarkMode ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="(auth)" />
        </Stack>
        {isCheckingAuth && (
          <View style={[StyleSheet.absoluteFill, styles.loader]}>
            <ActivityIndicator size="large" color={colors?.primaryDark || '#000'} />
          </View>
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const getStyles = (colors) => StyleSheet.create({
  loader: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors?.background || '#fff',
  },
});

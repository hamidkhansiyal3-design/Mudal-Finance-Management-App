import React, { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { BottomTabBar } from '@react-navigation/bottom-tabs';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import useThemeStore from '../../src/store/themeStore';
import useAssistantStore from '../../src/store/assistantStore';
import AssistantFab from '../../src/components/assistant/AssistantFab';
import AssistantChat from '../../src/components/assistant/AssistantChat';

// Sub-screens where the tab bar should be hidden
const HIDDEN_SCREENS = [
  'AddTransaction', 'TransactionDetail',
  'AddBudget', 'Recurring', 'RecurringDetail', 'AddRecurring',
  'Goals', 'AddGoal', 'GoalDetail',
  'EditProfile', 'SalarySettings', 'ChangePassword', 'Categories', 'AddCategory',
];

const ICONS = {
  index: ['home', 'home-outline'],
  analytics: ['stats-chart', 'stats-chart-outline'],
  transactions: ['swap-horizontal', 'swap-horizontal-outline'],
  budgets: ['wallet', 'wallet-outline'],
  profile: ['person', 'person-outline'],
};

// The stock tab bar, plus one job: tell the assistant button when a sub-screen
// (where the tab bar is hidden) is showing, so the button hides there too.
function TabBarWithAssistantSync(props) {
  const setFabHidden = useAssistantStore((s) => s.setFabHidden);
  const focused = props.state.routes[props.state.index];
  const hidden = HIDDEN_SCREENS.includes(getFocusedRouteNameFromRoute(focused));
  useEffect(() => {
    setFabHidden(hidden);
  }, [hidden]);
  return <BottomTabBar {...props} />;
}

export default function TabLayout() {
  const { colors, isDarkMode } = useThemeStore();

  const tabBarDisplay = (route) =>
    HIDDEN_SCREENS.includes(getFocusedRouteNameFromRoute(route)) ? 'none' : 'flex';

  return (
    <View style={{ flex: 1 }}>
    <Tabs
      tabBar={(props) => <TabBarWithAssistantSync {...props} />}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primaryDark,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarBackground: () =>
          Platform.OS === 'ios' ? (
            <BlurView
              tint={isDarkMode ? 'dark' : 'light'}
              intensity={80}
              style={StyleSheet.absoluteFill}
            />
          ) : null,
        tabBarStyle: {
          position: Platform.OS === 'ios' ? 'absolute' : 'relative',
          backgroundColor:
            Platform.OS === 'ios' ? 'transparent' : isDarkMode ? '#1E1E1E' : '#FFFFFF',
          borderTopColor: colors.borderLight,
          display: tabBarDisplay(route),
        },
        tabBarIcon: ({ focused, color, size }) => {
          const [active, inactive] = ICONS[route.name] || ICONS.index;
          return <Ionicons name={focused ? active : inactive} size={size} color={color} />;
        },
      })}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarLabel: 'Home' }} />
      <Tabs.Screen name="analytics" options={{ title: 'Statistic', tabBarLabel: 'Statistic' }} />
      <Tabs.Screen name="transactions" options={{ title: 'Activity', tabBarLabel: 'Activity' }} />
      <Tabs.Screen name="budgets" options={{ title: 'Budget', tabBarLabel: 'Budget' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarLabel: 'Profile' }} />
    </Tabs>
    <AssistantFab />
    <AssistantChat />
    </View>
  );
}

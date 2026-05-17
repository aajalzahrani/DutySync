// App.tsx
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useNotifications } from './app/useNotifications';
import { colors, getRoleConfig } from './app/theme';
import { isManagementRole } from './app/DutySyncUI';
import { useNotificationListener } from './app/usePushNotifications';

import LoginScreen              from './app/LoginScreen';
import ActivateAccountScreen    from './app/ActivateAccountScreen';
import PrivacyPolicyScreen      from './app/PrivacyPolicyScreen';
import ResetPasswordScreen      from './app/ResetPasswordScreen';
import ForceChangePasswordScreen from './app/ForceChangePasswordScreen';
import HomeScreen               from './app/HomeScreen';
import RequestsScreen           from './app/RequestsScreen';
import AlertsScreen             from './app/AlertsScreen';
import NewRequestScreen         from './app/NewRequestScreen';
import ProfileScreen            from './app/ProfileScreen';
import ReportsScreen            from './app/ReportsScreen';
import RequestDetailsScreen     from './app/RequestDetailsScreen';
import EmployeeManagementScreen from './app/EmployeeManagementScreen';
import SwapRequestScreen        from './app/SwapRequestScreen';
import SwapInboxScreen          from './app/SwapInboxScreen';
import SwapApprovalsScreen      from './app/SwapApprovalsScreen';
import RequestSettingsScreen    from './app/RequestSettingsScreen';
import OperationsDashboardScreen from './app/OperationsDashboardScreen';
import BookingsScreen           from './app/BookingsScreen';
import OwnerPasswordResetScreen from './app/OwnerPasswordResetScreen';

const Stack = createStackNavigator();
const Tab   = createBottomTabNavigator();

function PolicyScreenWrapper({ navigation, route }: any) {
  const user = route?.params?.user;
  return <PrivacyPolicyScreen onAccept={() => navigation.replace('MainTabs', { user })} />;
}

function MainTabs({ route, navigation }: any) {
  const user = route?.params?.user || {};
  const role = user?.role || 'employee';
  const roleCfg = getRoleConfig(role);
  const management = isManagementRole(role);
  const { unreadCount } = useNotifications(user?.employeeId || '');

  useNotificationListener(navigation);

  const tabs = management
    ? [
        { name: 'HomeTab', label: 'Home', component: HomeScreen, icon: ['home-outline', 'home'] },
        { name: 'RequestsTab', label: 'Requests', component: RequestsScreen, icon: ['document-text-outline', 'document-text'] },
        { name: 'BookingsTab', label: 'Bookings', component: BookingsScreen, icon: ['ticket-outline', 'ticket'] },
        { name: 'DashboardTab', label: 'Dashboard', component: OperationsDashboardScreen, icon: ['grid-outline', 'grid'] },
        { name: 'Profile', label: 'Profile', component: ProfileScreen, icon: ['person-outline', 'person'] },
      ]
    : [
        { name: 'HomeTab', label: 'Home', component: HomeScreen, icon: ['home-outline', 'home'] },
        { name: 'RequestsTab', label: 'Requests', component: RequestsScreen, icon: ['document-text-outline', 'document-text'] },
        { name: 'Profile', label: 'Profile', component: ProfileScreen, icon: ['person-outline', 'person'] },
      ];

  return (
    <Tab.Navigator
      screenOptions={({ route: r }) => ({
        headerShown: false,
        tabBarStyle: {
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: Platform.OS === 'ios' ? 18 : 12,
          height: Platform.OS === 'ios' ? 76 : 70,
          paddingTop: 8,
          paddingBottom: Platform.OS === 'ios' ? 18 : 10,
          borderRadius: 30,
          backgroundColor: 'rgba(255,255,255,0.97)',
          borderTopWidth: 0,
          borderWidth: 1,
          borderColor: colors.lightBorder || colors.border,
          elevation: 12,
          shadowColor: '#061B35',
          shadowOffset: { width: 0, height: 16 },
          shadowOpacity: 0.16,
          shadowRadius: 22,
        },
        tabBarActiveTintColor: colors.coral || colors.accent,
        tabBarInactiveTintColor: colors.mutedText || colors.subtle,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '900' },
        tabBarIcon: ({ color, focused }) => {
          const tab = tabs.find((t) => t.name === r.name);
          const iconName: any = focused ? tab?.icon[1] : tab?.icon[0];
          return (
            <View style={{ alignItems: 'center' }}>
              <Ionicons name={iconName || 'ellipse-outline'} size={focused ? 23 : 21} color={focused ? (colors.coral || colors.accent) : color} />
              {r.name === 'HomeTab' && unreadCount > 0 && (
                <View style={badge.wrap}><Text style={badge.text}>{unreadCount > 9 ? '9+' : unreadCount}</Text></View>
              )}
            </View>
          );
        },
      })}
    >
      {tabs.map((tab) => (
        <Tab.Screen
          key={tab.name}
          name={tab.name}
          component={tab.component}
          initialParams={{ user, roleCfg }}
          options={{ tabBarLabel: tab.label }}
        />
      ))}
    </Tab.Navigator>
  );
}

export default function App() {
  const [initialUser, setInitialUser] = useState<any>(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    let mounted = true;

    AsyncStorage.getItem('currentUser')
      .then((stored) => {
        if (!mounted) return;
        if (stored) {
          try {
            setInitialUser(JSON.parse(stored));
          } catch {
            setInitialUser(null);
          }
        }
      })
      .finally(() => {
        if (mounted) setBooting(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  if (booting) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream }}>
        <ActivityIndicator color={colors.coral} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName={initialUser ? "MainTabs" : "Login"} screenOptions={{ headerShown: false, cardStyle: { backgroundColor: colors.cream } }}>
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="ActivateAccount" component={ActivateAccountScreen} />
        <Stack.Screen name="PolicyScreen" component={PolicyScreenWrapper} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="OwnerPasswordReset" component={OwnerPasswordResetScreen} />
        <Stack.Screen name="ForceChangePassword" component={ForceChangePasswordScreen} />

        <Stack.Screen name="MainTabs" component={MainTabs} initialParams={initialUser ? { user: initialUser } : undefined} />
        <Stack.Screen name="Alerts" component={AlertsScreen} />
        <Stack.Screen name="NewRequest" component={NewRequestScreen} />
        <Stack.Screen name="RequestDetails" component={RequestDetailsScreen} />
        <Stack.Screen name="EmployeeManagement" component={EmployeeManagementScreen} />
        <Stack.Screen name="RequestSettings" component={RequestSettingsScreen} />
        <Stack.Screen name="Reports" component={ReportsScreen} />
        <Stack.Screen name="Bookings" component={BookingsScreen} />
        <Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />

        <Stack.Screen name="SwapRequest" component={SwapRequestScreen} />
        <Stack.Screen name="SwapInbox" component={SwapInboxScreen} />
        <Stack.Screen name="SwapApprovals" component={SwapApprovalsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const badge = {
  wrap: {
    position: 'absolute' as const,
    top: -4,
    right: -7,
    backgroundColor: colors.coral,
    borderRadius: 9,
    minWidth: 16,
    height: 16,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  text: { color: '#FFFFFF', fontSize: 9, fontWeight: '900' as const },
};

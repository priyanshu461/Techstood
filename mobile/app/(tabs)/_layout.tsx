import React from 'react';
import { useWindowDimensions } from 'react-native';
import { Tabs } from 'expo-router';
import {
  BookOpen,
  FileText,
  Home,
  LayoutDashboard,
  ShieldCheck,
  User,
} from 'lucide-react-native';
import { useAuthStore } from '@/store/useAuthStore';

export default function TabsLayout() {
  const role = useAuthStore((s) => s.profile?.role ?? 'student');
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;

  const homeTitle =
    role === 'admin' ? 'Admin' : role === 'teacher' ? 'Studio' : 'Home';
  const batchesTitle =
    role === 'admin'
      ? 'All Courses'
      : role === 'teacher'
        ? 'My Courses'
        : 'My Batches';

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#D9232D',
        tabBarInactiveTintColor: '#64748B',
        tabBarStyle: isDesktop
          ? { display: 'none' }
          : {
              backgroundColor: '#FFFFFF',
              borderTopColor: '#E2E8F0',
              height: 62,
              paddingBottom: 8,
              paddingTop: 6,
            },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: homeTitle,
          tabBarIcon: ({ color, size }) =>
            role === 'admin' ? (
              <ShieldCheck color={color} size={size} />
            ) : role === 'teacher' ? (
              <LayoutDashboard color={color} size={size} />
            ) : (
              <Home color={color} size={size} />
            ),
        }}
      />
      <Tabs.Screen
        name="batches"
        options={{
          title: batchesTitle,
          tabBarIcon: ({ color, size }) => (
            <BookOpen color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="notes"
        options={{
          title: 'Notes',
          tabBarIcon: ({ color, size }) => (
            <FileText color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <User color={color} size={size} />,
        }}
      />
    </Tabs>
  );
}

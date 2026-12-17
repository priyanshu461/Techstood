import React, { useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  SafeAreaView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Bell, Menu } from 'lucide-react-native';
import { useAuthStore } from '@/store/useAuthStore';
import { SidebarDrawer } from '@/components/SidebarDrawer';

interface ResponsiveShellProps {
  title?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Provides a role-aware responsive application shell:
 * - Desktop / Wide Tablets (>= 900px): persistent left SidebarDrawer + clean desktop top bar
 * - Mobile (< 900px): compact header with Hamburger Drawer button + TechStood Logo + Notification Bell
 */
export const ResponsiveShell: React.FC<ResponsiveShellProps> = ({
  title,
  subtitle,
  rightSlot,
  children,
}) => {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const unreadNotifications = useAuthStore((s) => s.unreadNotifications);
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <View className="flex-1 flex-row">
        {isDesktop ? (
          <View className="w-72 border-r border-slate-200 bg-white">
            <SidebarDrawer />
          </View>
        ) : null}

        <View className="flex-1">
          {/* Top Navigation Bar */}
          <View className="flex-row items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
            <View className="flex-1 flex-row items-center gap-3">
              {!isDesktop ? (
                <Pressable
                  onPress={() => setDrawerOpen(true)}
                  className="h-10 w-10 items-center justify-center rounded-xl bg-slate-100"
                >
                  <Menu color="#0F172A" size={20} />
                </Pressable>
              ) : null}

              {!isDesktop ? (
                <Image
                  source={require('@/assets/icon.png')}
                  className="h-8 w-8 rounded-lg"
                />
              ) : null}

              <View className="flex-1">
                <Text
                  numberOfLines={1}
                  className="text-base font-extrabold text-brand-ink"
                >
                  {title || 'TechStood'}
                </Text>
                {subtitle ? (
                  <Text numberOfLines={1} className="text-[11px] text-slate-500">
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            </View>

            <View className="flex-row items-center gap-2">
              {rightSlot}
              <Pressable
                onPress={() => router.push('/notifications')}
                className="relative h-10 w-10 items-center justify-center rounded-xl bg-slate-100"
              >
                <Bell color="#0F172A" size={18} />
                {unreadNotifications > 0 ? (
                  <View className="absolute -right-1 -top-1 min-w-[18px] items-center rounded-full bg-brand-crimson px-1 py-0.5">
                    <Text className="text-[9px] font-extrabold text-white">
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            </View>
          </View>

          <View className="flex-1">{children}</View>
        </View>
      </View>

      {/* Mobile Slide-Out Sidebar Modal */}
      {!isDesktop ? (
        <Modal
          visible={drawerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setDrawerOpen(false)}
        >
          <View className="flex-1 flex-row bg-slate-950/55">
            <View className="h-full w-80 max-w-[84%] bg-white shadow-2xl">
              <SafeAreaView className="flex-1">
                <SidebarDrawer
                  showCloseButton
                  onClose={() => setDrawerOpen(false)}
                />
              </SafeAreaView>
            </View>
            <Pressable
              onPress={() => setDrawerOpen(false)}
              className="flex-1"
            />
          </View>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
};

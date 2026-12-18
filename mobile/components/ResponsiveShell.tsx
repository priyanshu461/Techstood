import React, { useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Bell,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react-native';
import {
  getBottomSafePadding,
  getTopSafePadding,
} from '@/components/ScreenSafeArea';
import { SidebarDrawer } from '@/components/SidebarDrawer';
import { useAuthStore } from '@/store/useAuthStore';
import { useUiStore } from '@/store/useUiStore';

interface ResponsiveShellProps {
  title?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Provides a role-aware responsive application shell:
 * - Desktop / Wide Tablets (>= 900px): collapsible left SidebarDrawer + clean desktop top bar
 * - Mobile (< 900px): safe-area-inset top app header with Hamburger Drawer button + TechStood Logo + Notification Bell
 */
export const ResponsiveShell: React.FC<ResponsiveShellProps> = ({
  title,
  subtitle,
  rightSlot,
  children,
}) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const unreadNotifications = useAuthStore((s) => s.unreadNotifications);
  const desktopSidebarCollapsed = useUiStore((s) => s.desktopSidebarCollapsed);
  const toggleDesktopSidebar = useUiStore((s) => s.toggleDesktopSidebar);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const topPad = isDesktop ? 0 : getTopSafePadding(insets.top);
  const bottomPad = isDesktop ? 0 : getBottomSafePadding(insets.bottom, 0);
  const showInlineMobileLogo = !isDesktop && (!rightSlot || width >= 430);
  const showDesktopRail = isDesktop && !desktopSidebarCollapsed;

  return (
    <View className="flex-1 bg-slate-50">
      <View className="flex-1 flex-row">
        {showDesktopRail ? (
          <View
            style={{
              width: 272,
              minWidth: 272,
              maxWidth: 272,
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
            }}
            className="border-r border-slate-200 bg-white"
          >
            <SidebarDrawer isDesktopRail />
          </View>
        ) : null}

        <View style={{ flex: 1, minWidth: 0, backgroundColor: '#F8FAFC' }}>
          {/* Top App Header Bar (always positioned safely below system status bar) */}
          <View
            style={{ paddingTop: topPad }}
            className="border-b border-slate-200 bg-white shadow-sm"
          >
            <View className="h-14 flex-row items-center justify-between px-3">
              <View className="min-w-0 flex-1 flex-row items-center gap-2.5 pr-2">
                {!isDesktop ? (
                  <Pressable
                    onPress={() => setDrawerOpen(true)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Open navigation menu"
                    className="h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 active:bg-slate-200"
                  >
                    <Menu color="#0F172A" size={19} />
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={toggleDesktopSidebar}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={
                      desktopSidebarCollapsed
                        ? 'Show navigation sidebar'
                        : 'Hide navigation sidebar'
                    }
                    className="h-9 shrink-0 flex-row items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 active:bg-slate-200"
                  >
                    {desktopSidebarCollapsed ? (
                      <PanelLeftOpen color="#0F172A" size={16} />
                    ) : (
                      <PanelLeftClose color="#0F172A" size={16} />
                    )}
                    <Text className="text-[11px] font-bold text-slate-700">
                      {desktopSidebarCollapsed ? 'Menu' : 'Hide'}
                    </Text>
                  </Pressable>
                )}

                {showInlineMobileLogo || (isDesktop && desktopSidebarCollapsed) ? (
                  <Image
                    source={require('@/assets/icon.png')}
                    style={{ width: 30, height: 30, borderRadius: 8 }}
                    resizeMode="cover"
                    className="h-7 w-7 shrink-0 rounded-lg"
                  />
                ) : null}

                <View className="min-w-0 flex-1">
                  <Text
                    numberOfLines={1}
                    className="text-[15px] font-extrabold text-brand-ink sm:text-base"
                  >
                    {title || 'TechStood'}
                  </Text>
                  {subtitle ? (
                    <Text
                      numberOfLines={1}
                      className="text-[11px] font-medium text-slate-500"
                    >
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View className="shrink-0 flex-row items-center gap-1.5">
                {rightSlot}
                <Pressable
                  onPress={() => router.push('/notifications')}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Open notifications"
                  className="relative h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 active:bg-slate-200"
                >
                  <Bell color="#0F172A" size={17} />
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
          </View>

          <View className="flex-1">{children}</View>
        </View>
      </View>

      {/* Mobile Slide-Out Sidebar Modal */}
      {!isDesktop ? (
        <Modal
          visible={drawerOpen}
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={() => setDrawerOpen(false)}
        >
          <View className="flex-1 flex-row bg-slate-950/55">
            <View
              style={{
                paddingTop: topPad,
                paddingBottom: bottomPad,
              }}
              className="h-full w-80 max-w-[85%] bg-white shadow-2xl"
            >
              <SidebarDrawer
                showCloseButton
                onClose={() => setDrawerOpen(false)}
              />
            </View>
            <Pressable
              onPress={() => setDrawerOpen(false)}
              className="flex-1"
            />
          </View>
        </Modal>
      ) : null}
    </View>
  );
};

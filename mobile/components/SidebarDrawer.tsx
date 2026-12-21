import React from 'react';
import {
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import {
  Award,
  Bell,
  BookOpen,
  ClipboardCheck,
  Download,
  FileText,
  Gift,
  Globe,
  Home,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  MonitorDown,
  Settings,
  Shield,
  ShieldCheck,
  UserCheck,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { isElectronDesktop } from '@/lib/desktopBridge';
import { useAuthStore } from '@/store/useAuthStore';
import { usePwaInstall } from '@/lib/pwa';
import { useUiStore } from '@/store/useUiStore';

interface SidebarDrawerProps {
  onNavigate?: () => void;
  showCloseButton?: boolean;
  onClose?: () => void;
  isDesktopRail?: boolean;
}

export const SidebarDrawer: React.FC<SidebarDrawerProps> = ({
  onNavigate,
  showCloseButton = false,
  onClose,
  isDesktopRail = false,
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const profile = useAuthStore((s) => s.profile);
  const unreadNotifications = useAuthStore((s) => s.unreadNotifications);
  const signOut = useAuthStore((s) => s.signOut);
  const { canInstall, promptInstall } = usePwaInstall();
  const toggleDesktopSidebar = useUiStore((s) => s.toggleDesktopSidebar);

  const role = profile?.role ?? 'student';
  const roleLabel =
    role === 'admin'
      ? 'Administrator'
      : role === 'teacher'
        ? 'Faculty Member'
        : 'Student';

  const navigate = (href: string) => {
    onNavigate?.();
    onClose?.();
    if (
      href === '/' ||
      href === '/batches' ||
      href === '/tests' ||
      href === '/notes' ||
      href === '/profile'
    ) {
      router.replace(href as never);
      return;
    }
    router.push(href as never);
  };

  const handleInstallDesktop = async () => {
    const installed = await promptInstall();
    if (!installed && Platform.OS === 'web') {
      Alert.alert(
        'Install Desktop App',
        'In Chrome or Edge, click the Install icon in the browser address bar (right side) or open Menu -> Install TechStood Learning.',
      );
    }
  };

  const handleSignOut = () => {
    onClose?.();
    if (Platform.OS === 'web') {
      void signOut();
      return;
    }
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => void signOut(),
      },
    ]);
  };

  const navItems: Array<{
    label: string;
    href: string;
    activeMatch: (path: string) => boolean;
    icon: LucideIcon;
    badge?: number;
  }> = [
    {
      label:
        role === 'admin'
          ? 'Admin Console'
          : role === 'teacher'
            ? 'Teacher Dashboard'
            : 'Home',
      href: '/',
      activeMatch: (p) => p === '/' || p === '/(tabs)' || p === '/index',
      icon:
        role === 'admin'
          ? ShieldCheck
          : role === 'teacher'
            ? LayoutDashboard
            : Home,
    },
    {
      label:
        role === 'admin'
          ? 'All Batches'
          : role === 'teacher'
            ? 'Assigned Batches'
            : 'My Batches',
      href: '/batches',
      activeMatch: (p) => p.includes('batches'),
      icon: BookOpen,
    },
    {
      label: 'Mock Tests',
      href: '/tests',
      activeMatch: (p) => p.includes('/tests'),
      icon: ClipboardCheck,
    },
    {
      label: 'Offline Downloads',
      href: '/notes',
      activeMatch: (p) => p.includes('/notes'),
      icon: Download,
    },
    {
      label: 'Free Material',
      href: '/free-material',
      activeMatch: (p) => p.includes('free-material'),
      icon: Gift,
    },
    {
      label: 'Notifications',
      href: '/notifications',
      activeMatch: (p) => p.includes('notifications'),
      icon: Bell,
      badge: unreadNotifications,
    },
  ];

  if (role === 'teacher' || role === 'admin') {
    navItems.splice(2, 0,
      {
        label: 'Faculty Studio',
        href: '/studio',
        activeMatch: (p) => p.includes('studio'),
        icon: FileText,
      },
      {
        label: 'Test Manager',
        href: '/admin/tests',
        activeMatch: (p) => p.includes('/admin/tests'),
        icon: ClipboardCheck,
      },
    );
  }

  if (role === 'admin') {
    navItems.splice(4, 0,
      {
        label: 'Certificate Center',
        href: '/admin/certificate-design',
        activeMatch: (p) => p.includes('certificate-design'),
        icon: Award,
      },
      {
        label: 'Fee & Revenue',
        href: '/admin/fees',
        activeMatch: (p) => p.includes('/admin/fees'),
        icon: IndianRupee,
      },
    );
  }

  const secondaryItems: Array<{
    label: string;
    href: string;
    activeMatch: (path: string) => boolean;
    icon: LucideIcon;
  }> = [
    {
      label: 'Edit Profile',
      href: '/edit-profile',
      activeMatch: (p) => p.includes('edit-profile'),
      icon: UserCheck,
    },
    {
      label: 'Settings & Permissions',
      href: '/settings',
      activeMatch: (p) => p.includes('settings'),
      icon: Settings,
    },
    {
      label: 'Connect With Us',
      href: '/legal?tab=connect',
      activeMatch: (p) => p.includes('legal'),
      icon: Globe,
    },
    {
      label: 'Privacy Policy & Terms',
      href: '/legal?tab=privacy',
      activeMatch: () => false,
      icon: Shield,
    },
  ];

  return (
    <View className="flex-1 bg-white">
      {/* Brand + Close Header */}
      <View className="flex-row items-center justify-between border-b border-slate-100 px-5 pb-4 pt-5">
        <View className="flex-1 flex-row items-center gap-2.5 pr-2">
          <Image
            source={require('@/assets/icon.png')}
            style={{ width: 36, height: 36, borderRadius: 10 }}
            resizeMode="cover"
            className="h-9 w-9 shrink-0 rounded-xl"
          />
          <View className="flex-1">
            <Text className="text-base font-extrabold text-brand-ink">
              TechStood
            </Text>
            <Text className="text-[10px] font-bold uppercase tracking-wider text-brand-crimson">
              Learning Portal
            </Text>
          </View>
        </View>
        {showCloseButton ? (
          <Pressable
            onPress={onClose}
            accessibilityLabel="Close navigation drawer"
            className="h-8 w-8 items-center justify-center rounded-full bg-slate-100 active:bg-slate-200"
          >
            <X color="#334155" size={18} />
          </Pressable>
        ) : isDesktopRail ? (
          <Pressable
            onPress={toggleDesktopSidebar}
            accessibilityLabel="Collapse sidebar"
            className="h-8 w-8 items-center justify-center rounded-xl bg-slate-100 active:bg-slate-200"
          >
            <X color="#334155" size={16} />
          </Pressable>
        ) : null}
      </View>

      {/* User Card */}
      <Pressable
        onPress={() => navigate('/edit-profile')}
        className="mx-4 mt-4 flex-row items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3"
      >
        {profile?.avatar_url ? (
          <Image
            source={{ uri: profile.avatar_url }}
            style={{ width: 44, height: 44, borderRadius: 22 }}
            resizeMode="cover"
            className="h-11 w-11 shrink-0 rounded-full bg-slate-200"
          />
        ) : (
          <View className="h-11 w-11 items-center justify-center rounded-full bg-brand-crimson">
            <Text className="text-sm font-extrabold text-white">
              {(profile?.full_name || profile?.email || 'U')
                .slice(0, 2)
                .toUpperCase()}
            </Text>
          </View>
        )}
        <View className="flex-1">
          <Text
            numberOfLines={1}
            className="text-xs font-extrabold text-brand-ink"
          >
            {profile?.full_name?.trim() || 'TechStood Member'}
          </Text>
          <Text numberOfLines={1} className="mt-0.5 text-[11px] text-slate-500">
            {profile?.email || profile?.phone || 'Complete profile'}
          </Text>
          <View className="mt-1 self-start rounded-md bg-red-50 px-2 py-0.5">
            <Text className="text-[9px] font-extrabold uppercase tracking-wider text-brand-crimson">
              {roleLabel}
            </Text>
          </View>
        </View>
      </Pressable>

      {/* Scrollable Navigation */}
      <ScrollView
        className="mt-3 flex-1 px-3"
        showsVerticalScrollIndicator={false}
      >
        <Text className="px-2 pb-1.5 pt-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
          Navigation
        </Text>
        <View className="gap-1">
          {navItems.map((item) => {
            const IconComp = item.icon;
            const active = item.activeMatch(pathname);
            return (
              <Pressable
                key={item.label}
                onPress={() => navigate(item.href)}
                className={`flex-row items-center justify-between rounded-xl px-3 py-2.5 ${
                  active ? 'bg-red-50' : 'bg-transparent'
                }`}
              >
                <View className="flex-row items-center gap-3">
                  <IconComp
                    color={active ? '#D9232D' : '#475569'}
                    size={18}
                  />
                  <Text
                    className={`text-xs font-bold ${
                      active ? 'text-brand-crimson' : 'text-slate-700'
                    }`}
                  >
                    {item.label}
                  </Text>
                </View>
                {item.badge && item.badge > 0 ? (
                  <View className="rounded-full bg-brand-crimson px-2 py-0.5">
                    <Text className="text-[10px] font-extrabold text-white">
                      {item.badge > 99 ? '99+' : item.badge}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <Text className="mt-4 px-2 pb-1.5 pt-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
          Account & Support
        </Text>
        <View className="gap-1">
          {secondaryItems.map((item) => {
            const IconComp = item.icon;
            return (
              <Pressable
                key={item.label}
                onPress={() => navigate(item.href)}
                className="flex-row items-center gap-3 rounded-xl px-3 py-2.5"
              >
                <IconComp color="#475569" size={18} />
                <Text className="text-xs font-bold text-slate-700">
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {!isElectronDesktop() && (Platform.OS === 'web' || canInstall) ? (
          <Pressable
            onPress={handleInstallDesktop}
            className="mt-4 flex-row items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5"
          >
            <MonitorDown color="#4F46E5" size={18} />
            <View className="flex-1">
              <Text className="text-xs font-extrabold text-indigo-900">
                Install Desktop App
              </Text>
              <Text className="text-[10px] text-indigo-700">
                Open TechStood standalone on Windows/Mac
              </Text>
            </View>
          </Pressable>
        ) : isElectronDesktop() ? (
          <View className="mt-4 flex-row items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <MonitorDown color="#0F172A" size={18} />
            <View className="flex-1">
              <Text className="text-xs font-extrabold text-brand-ink">
                Windows Desktop Edition
              </Text>
              <Text className="text-[10px] text-slate-500">
                Native installed TechStood app
              </Text>
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Sign Out Footer */}
      <View className="border-t border-slate-100 p-3">
        <Pressable
          onPress={handleSignOut}
          className="flex-row items-center justify-center gap-2 rounded-xl bg-slate-100 py-3"
        >
          <LogOut color="#DC2626" size={16} />
          <Text className="text-xs font-extrabold text-red-600">Sign Out</Text>
        </Pressable>
      </View>
    </View>
  );
};

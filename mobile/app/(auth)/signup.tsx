import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Link, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  GraduationCap,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import type { UserRole } from '@/types';

const ROLE_OPTIONS: Array<{
  value: UserRole;
  label: string;
  hint: string;
  icon: typeof GraduationCap;
}> = [
  {
    value: 'student',
    label: 'Student',
    hint: 'Buy batches, join live classes & watch VOD',
    icon: GraduationCap,
  },
  {
    value: 'teacher',
    label: 'Teacher',
    hint: 'Create courses, go live & upload lectures',
    icon: Users,
  },
  {
    value: 'admin',
    label: 'Admin',
    hint: 'Manage platform, courses & revenue stats',
    icon: ShieldCheck,
  },
];

export default function SignupScreen() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole>('student');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSignup = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!fullName.trim() || !email.trim() || password.length < 6) {
      setErrorMsg(
        'Enter your full name, valid email, and a password of at least 6 characters.',
      );
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            phone: phone.trim() || null,
            role: selectedRole,
          },
        },
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      if (!data.session) {
        setSuccessMsg(
          'Account created! Please check your email inbox to confirm, then sign in.',
        );
      } else {
        router.replace('/(tabs)');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-brand-paper">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
          className="px-5 py-6"
          keyboardShouldPersistTaps="handled"
        >
          <View className="mb-5">
            <View className="mb-2 self-start rounded-full bg-brand-saffronSoft px-3 py-1">
              <Text className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                Join TechStood
              </Text>
            </View>
            <Text className="text-3xl font-extrabold text-brand-ink">
              Create Account
            </Text>
            <Text className="mt-1 text-sm text-brand-muted">
              Choose a role below to test Student, Teacher, or Admin flows.
            </Text>
          </View>

          <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
            {errorMsg ? (
              <View className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5">
                <Text className="text-xs font-semibold text-brand-crimsonDark">
                  {errorMsg}
                </Text>
              </View>
            ) : null}

            {successMsg ? (
              <View className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
                <Text className="text-xs font-semibold text-emerald-700">
                  {successMsg}
                </Text>
              </View>
            ) : null}

            {/* Role Selection Pills for Testing */}
            <Text className="mb-2 text-xs font-bold uppercase tracking-wider text-brand-muted">
              Select Account Role (Testing)
            </Text>
            <View className="mb-4 flex-row gap-2">
              {ROLE_OPTIONS.map((item) => {
                const Icon = item.icon;
                const active = selectedRole === item.value;
                return (
                  <Pressable
                    key={item.value}
                    onPress={() => setSelectedRole(item.value)}
                    className={`flex-1 items-center rounded-2xl border p-2.5 ${
                      active
                        ? 'border-brand-crimson bg-red-50'
                        : 'border-brand-border bg-slate-50'
                    }`}
                  >
                    <Icon
                      size={18}
                      color={active ? '#D9232D' : '#64748B'}
                    />
                    <Text
                      className={`mt-1 text-xs font-extrabold ${
                        active ? 'text-brand-crimson' : 'text-brand-ink'
                      }`}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text className="mb-4 text-[11px] font-medium text-brand-muted">
              {ROLE_OPTIONS.find((r) => r.value === selectedRole)?.hint}
            </Text>

            <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-brand-muted">
              Full Name
            </Text>
            <View className="mb-3.5 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
              <User color="#64748B" size={18} />
              <TextInput
                className="ml-2.5 flex-1 py-3 text-sm font-medium text-brand-ink"
                placeholder="Aarav Sharma"
                placeholderTextColor="#94A3B8"
                value={fullName}
                onChangeText={setFullName}
              />
            </View>

            <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-brand-muted">
              Email
            </Text>
            <View className="mb-3.5 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
              <Mail color="#64748B" size={18} />
              <TextInput
                className="ml-2.5 flex-1 py-3 text-sm font-medium text-brand-ink"
                placeholder="aarav@techstood.in"
                placeholderTextColor="#94A3B8"
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
              />
            </View>

            <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-brand-muted">
              Phone (Optional)
            </Text>
            <View className="mb-3.5 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
              <Phone color="#64748B" size={18} />
              <TextInput
                className="ml-2.5 flex-1 py-3 text-sm font-medium text-brand-ink"
                placeholder="+91 98765 43210"
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
              />
            </View>

            <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-brand-muted">
              Password
            </Text>
            <View className="mb-5 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
              <Lock color="#64748B" size={18} />
              <TextInput
                className="ml-2.5 flex-1 py-3 text-sm font-medium text-brand-ink"
                placeholder="Min 6 characters"
                placeholderTextColor="#94A3B8"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
              />
            </View>

            <Pressable
              disabled={loading}
              onPress={handleSignup}
              className="items-center justify-center rounded-2xl bg-brand-crimson py-4 active:bg-brand-crimsonDark"
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                  Create {selectedRole} Account
                </Text>
              )}
            </Pressable>
          </View>

          <View className="mt-6 flex-row items-center justify-center gap-1.5">
            <Text className="text-sm text-brand-muted">
              Already have an account?
            </Text>
            <Link href="/(auth)/login" asChild>
              <Pressable>
                <Text className="text-sm font-extrabold text-brand-crimson">
                  Sign In
                </Text>
              </Pressable>
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

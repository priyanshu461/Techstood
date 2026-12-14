import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { Lock, Mail, Phone, User } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';

export default function SignupScreen() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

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
          <View className="mb-6">
            <View className="mb-3 flex-row items-center gap-2.5">
              <Image
                source={require('@/assets/icon.png')}
                className="h-10 w-10 rounded-2xl"
                resizeMode="cover"
              />
              <View>
                <Text className="text-xl font-extrabold text-brand-ink">
                  TechStood
                </Text>
                <Text className="text-[11px] font-bold uppercase tracking-wider text-brand-crimson">
                  Student Registration
                </Text>
              </View>
            </View>
            <Text className="text-3xl font-extrabold text-brand-ink">
              Create Account
            </Text>
            <Text className="mt-1 text-sm text-brand-muted">
              Sign up to join live batches, recorded lectures, and study notes.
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
                  Create Account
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

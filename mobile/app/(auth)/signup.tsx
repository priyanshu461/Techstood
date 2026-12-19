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
  useWindowDimensions,
} from 'react-native';
import { Link, useRouter, type Href } from 'expo-router';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export default function SignupScreen() {
  const router = useRouter();
  const syncAuthSession = useAuthStore((s) => s.syncAuthSession);
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSignup = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!fullName.trim() || !email.trim() || password.length < 6) {
      setErrorMsg(
        'Enter your full name, a valid email address, and a password with at least 6 characters.',
      );
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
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
          'Account created! Please check your email inbox to confirm your address before signing in.',
        );
      } else {
        await syncAuthSession(data.session);
        router.replace('/' as never);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenSafeArea className="flex-1 bg-slate-50" edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            padding: 20,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View
            className={`mx-auto w-full ${
              isDesktop
                ? 'max-w-5xl flex-row overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl'
                : 'max-w-md'
            }`}
          >
            {isDesktop ? (
              <View className="w-[44%] justify-between bg-brand-ink p-10">
                <View>
                  <View className="flex-row items-center gap-3">
                    <Image
                      source={require('@/assets/icon.png')}
                      style={{ width: 48, height: 48, borderRadius: 14 }}
                      resizeMode="cover"
                      className="h-12 w-12 rounded-2xl"
                    />
                    <View>
                      <Text className="text-xl font-extrabold text-white">
                        TechStood
                      </Text>
                      <Text className="text-[11px] font-bold uppercase tracking-widest text-brand-saffron">
                        Join Thousands of Learners
                      </Text>
                    </View>
                  </View>

                  <Text className="mt-8 text-3xl font-extrabold leading-9 text-white">
                    Create Your{'\n'}Learning Account
                  </Text>
                  <Text className="mt-3 text-xs leading-5 text-slate-300">
                    Start with free demo classes, structured batches, live polls,
                    downloadable PDF notes, and performance scorecards across
                    all your devices.
                  </Text>

                  <View className="mt-8 gap-3">
                    {[
                      'Free access to sample classes and PDFs',
                      'Instant batch enrollment & live notifications',
                      'Sync seamlessly across Android, iOS & Desktop',
                    ].map((point) => (
                      <View key={point} className="flex-row items-center gap-2.5">
                        <CheckCircle2 color="#22C55E" size={16} />
                        <Text className="text-xs font-medium text-slate-200">
                          {point}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>

                <View className="flex-row items-center gap-2 rounded-2xl bg-slate-800/80 p-3.5">
                  <ShieldCheck color="#F59E0B" size={18} />
                  <Text className="flex-1 text-[11px] text-slate-300">
                    Faculty & Admin roles are assigned centrally by the
                    Institute Administrator.
                  </Text>
                </View>
              </View>
            ) : (
              <View className="mb-5 items-center">
                <View className="flex-row items-center gap-3">
                  <Image
                    source={require('@/assets/icon.png')}
                    style={{ width: 48, height: 48, borderRadius: 14 }}
                    resizeMode="cover"
                    className="h-12 w-12 rounded-2xl shadow-sm"
                  />
                  <View>
                    <Text className="text-2xl font-extrabold text-brand-ink">
                      Create Account
                    </Text>
                    <Text className="text-[11px] font-bold uppercase tracking-wider text-brand-crimson">
                      Start Learning with TechStood
                    </Text>
                  </View>
                </View>
              </View>
            )}

            <View
              className={
                isDesktop
                  ? 'flex-1 justify-center p-10'
                  : 'rounded-3xl border border-slate-200 bg-white p-6 shadow-sm'
              }
            >
              <Text className="text-2xl font-extrabold text-brand-ink">
                Student Registration
              </Text>
              <Text className="mt-1 text-xs text-slate-500">
                Complete your details below to get started.
              </Text>

              {errorMsg ? (
                <View className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5">
                  <Text className="text-xs font-semibold text-red-700">
                    {errorMsg}
                  </Text>
                </View>
              ) : null}

              {successMsg ? (
                <View className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
                  <Text className="text-xs font-semibold text-emerald-700">
                    {successMsg}
                  </Text>
                </View>
              ) : null}

              <Text className="mb-1.5 mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">
                Full Name
              </Text>
              <View className="mb-3.5 flex-row items-center rounded-2xl border border-slate-200 bg-slate-50 px-3.5">
                <User color="#64748B" size={18} />
                <TextInput
                  className="ml-2.5 flex-1 py-3 text-sm font-medium text-brand-ink"
                  placeholder="Enter your full name"
                  placeholderTextColor="#94A3B8"
                  value={fullName}
                  onChangeText={setFullName}
                />
              </View>

              <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                Email Address
              </Text>
              <View className="mb-3.5 flex-row items-center rounded-2xl border border-slate-200 bg-slate-50 px-3.5">
                <Mail color="#64748B" size={18} />
                <TextInput
                  className="ml-2.5 flex-1 py-3 text-sm font-medium text-brand-ink"
                  placeholder="name@example.com"
                  placeholderTextColor="#94A3B8"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={email}
                  onChangeText={setEmail}
                />
              </View>

              <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                Phone Number (Optional)
              </Text>
              <View className="mb-3.5 flex-row items-center rounded-2xl border border-slate-200 bg-slate-50 px-3.5">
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

              <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                Password
              </Text>
              <View className="mb-5 flex-row items-center rounded-2xl border border-slate-200 bg-slate-50 px-3.5">
                <Lock color="#64748B" size={18} />
                <TextInput
                  className="ml-2.5 flex-1 py-3 text-sm font-medium text-brand-ink"
                  placeholder="Minimum 6 characters"
                  placeholderTextColor="#94A3B8"
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={setPassword}
                />
                <Pressable onPress={() => setShowPassword((v) => !v)}>
                  {showPassword ? (
                    <EyeOff color="#64748B" size={18} />
                  ) : (
                    <Eye color="#64748B" size={18} />
                  )}
                </Pressable>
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

              <View className="mt-5 flex-row items-center justify-center gap-1.5">
                <Text className="text-xs text-slate-500">
                  Already registered?
                </Text>
                <Link href={"/login" as Href} asChild>
                  <Pressable>
                    <Text className="text-xs font-extrabold text-brand-crimson">
                      Sign In
                    </Text>
                  </Pressable>
                </Link>
              </View>

              <View className="mt-4 flex-row flex-wrap items-center justify-center gap-1.5 border-t border-slate-100 pt-3">
                <Text className="text-[10px] text-slate-400">
                  By signing up you agree to our
                </Text>
                <Pressable
                  onPress={() => router.push('/legal?tab=privacy' as Href)}
                >
                  <Text className="text-[10px] font-bold text-slate-600 underline">
                    Privacy Policy
                  </Text>
                </Pressable>
                <Text className="text-[10px] text-slate-400">&</Text>
                <Pressable
                  onPress={() => router.push('/legal?tab=terms' as Href)}
                >
                  <Text className="text-[10px] font-bold text-slate-600 underline">
                    Terms
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenSafeArea>
  );
}

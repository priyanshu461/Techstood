import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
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
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MonitorDown,
  Phone,
  Radio,
  ShieldCheck,
  X,
} from 'lucide-react-native';
import { isElectronDesktop } from '@/lib/desktopBridge';
import { usePwaInstall } from '@/lib/pwa';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

type AuthMode = 'email' | 'phone';

export default function LoginScreen() {
  const router = useRouter();
  const syncAuthSession = useAuthStore((s) => s.syncAuthSession);
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const { canInstall, promptInstall } = usePwaInstall();

  const [mode, setMode] = useState<AuthMode>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Forgot password modal
  const [resetVisible, setResetVisible] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  const handleEmailLogin = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('Please enter your email address and password.');
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      if (data.session) {
        await syncAuthSession(data.session);
        router.replace('/' as never);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const cleaned = phone.trim();
    if (!cleaned.startsWith('+')) {
      setErrorMsg(
        'Enter mobile number with country code (e.g., +919876543210).',
      );
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({ phone: cleaned });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setOtpSent(true);
      setInfoMsg('Verification code sent via SMS.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setErrorMsg(null);
    if (!otp.trim()) {
      setErrorMsg('Enter the 6-digit verification code.');
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        phone: phone.trim(),
        token: otp.trim(),
        type: 'sms',
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      if (data.session) {
        await syncAuthSession(data.session);
        router.replace('/' as never);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const target = (resetEmail || email).trim();
    if (!target) {
      Alert.alert('Email Required', 'Enter your registered email address.');
      return;
    }
    setResetBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(target);
      if (error) throw new Error(error.message);
      setResetVisible(false);
      setInfoMsg(`Password reset link sent to ${target}.`);
    } catch (err) {
      Alert.alert(
        'Reset Failed',
        err instanceof Error ? err.message : 'Unable to send reset email.',
      );
    } finally {
      setResetBusy(false);
    }
  };

  const handleInstallDesktop = async () => {
    const installed = await promptInstall();
    if (!installed) {
      Alert.alert(
        'Install TechStood Desktop App',
        'In Chrome or Edge, click the Install icon in the browser address bar to open TechStood like a native Windows/Mac desktop app.',
      );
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
            {/* Left Showcase Panel on Desktop */}
            {isDesktop ? (
              <View className="w-[46%] justify-between bg-brand-ink p-10">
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
                        Online Learning Platform
                      </Text>
                    </View>
                  </View>

                  <Text className="mt-8 text-3xl font-extrabold leading-9 text-white">
                    Structured Batches.{'\n'}Live Classes.{'\n'}Real Results.
                  </Text>
                  <Text className="mt-3 text-xs leading-5 text-slate-300">
                    Access live two-way classrooms, HD recorded lectures,
                    chapter-wise PDF notes, mock tests, and admin analytics from
                    Android, iOS, or Desktop.
                  </Text>

                  <View className="mt-8 gap-3.5">
                    {[
                      {
                        icon: Radio,
                        label: 'Interactive Live Classes & Polls',
                      },
                      {
                        icon: BookOpen,
                        label: 'Recorded Lectures & Offline PDFs',
                      },
                      {
                        icon: CheckCircle2,
                        label: 'Timed Mock Tests with Analytics',
                      },
                      {
                        icon: ShieldCheck,
                        label: 'Unified Admin, Faculty & Student Portal',
                      },
                    ].map((feature) => {
                      const IconComp = feature.icon;
                      return (
                        <View
                          key={feature.label}
                          className="flex-row items-center gap-3"
                        >
                          <View className="h-8 w-8 items-center justify-center rounded-xl bg-slate-800">
                            <IconComp color="#F59E0B" size={16} />
                          </View>
                          <Text className="text-xs font-semibold text-slate-200">
                            {feature.label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>

                {!isElectronDesktop() && (canInstall || Platform.OS === 'web') ? (
                  <Pressable
                    onPress={handleInstallDesktop}
                    className="mt-8 flex-row items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-800 px-4 py-3"
                  >
                    <MonitorDown color="#F59E0B" size={17} />
                    <Text className="text-xs font-extrabold text-white">
                      Download / Install Desktop App
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              /* Mobile Compact Brand Header */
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
                      TechStood
                    </Text>
                    <Text className="text-[11px] font-bold uppercase tracking-widest text-brand-crimson">
                      Online Learning Platform
                    </Text>
                  </View>
                </View>
              </View>
            )}

            {/* Sign-In Form Card */}
            <View
              className={
                isDesktop
                  ? 'flex-1 justify-center p-10'
                  : 'rounded-3xl border border-slate-200 bg-white p-6 shadow-sm'
              }
            >
              <Text className="text-2xl font-extrabold text-brand-ink">
                Welcome Back
              </Text>
              <Text className="mt-1 text-xs leading-5 text-slate-500">
                Sign in with your account to access batches, live classes,
                faculty studio, or admin console.
              </Text>

              {/* Auth Mode Toggle */}
              <View className="my-5 flex-row rounded-2xl bg-slate-100 p-1">
                <Pressable
                  onPress={() => {
                    setMode('email');
                    setErrorMsg(null);
                  }}
                  className={`flex-1 rounded-xl py-2.5 ${
                    mode === 'email' ? 'bg-white shadow-sm' : ''
                  }`}
                >
                  <Text
                    className={`text-center text-xs font-extrabold ${
                      mode === 'email' ? 'text-brand-crimson' : 'text-slate-500'
                    }`}
                  >
                    Email & Password
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setMode('phone');
                    setErrorMsg(null);
                  }}
                  className={`flex-1 rounded-xl py-2.5 ${
                    mode === 'phone' ? 'bg-white shadow-sm' : ''
                  }`}
                >
                  <Text
                    className={`text-center text-xs font-extrabold ${
                      mode === 'phone' ? 'text-brand-crimson' : 'text-slate-500'
                    }`}
                  >
                    Mobile OTP
                  </Text>
                </Pressable>
              </View>

              {errorMsg ? (
                <View className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5">
                  <Text className="text-xs font-semibold text-red-700">
                    {errorMsg}
                  </Text>
                </View>
              ) : null}

              {infoMsg ? (
                <View className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
                  <Text className="text-xs font-semibold text-emerald-700">
                    {infoMsg}
                  </Text>
                </View>
              ) : null}

              {mode === 'email' ? (
                <>
                  <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Email Address
                  </Text>
                  <View className="mb-4 flex-row items-center rounded-2xl border border-slate-200 bg-slate-50 px-3.5">
                    <Mail color="#64748B" size={18} />
                    <TextInput
                      className="ml-2.5 flex-1 py-3.5 text-sm font-medium text-brand-ink"
                      placeholder="name@example.com"
                      placeholderTextColor="#94A3B8"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      value={email}
                      onChangeText={setEmail}
                    />
                  </View>

                  <View className="mb-1.5 flex-row items-center justify-between">
                    <Text className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Password
                    </Text>
                    <Pressable
                      onPress={() => {
                        setResetEmail(email);
                        setResetVisible(true);
                      }}
                    >
                      <Text className="text-xs font-bold text-brand-crimson">
                        Forgot Password?
                      </Text>
                    </Pressable>
                  </View>
                  <View className="mb-5 flex-row items-center rounded-2xl border border-slate-200 bg-slate-50 px-3.5">
                    <Lock color="#64748B" size={18} />
                    <TextInput
                      className="ml-2.5 flex-1 py-3.5 text-sm font-medium text-brand-ink"
                      placeholder="Enter your password"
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
                    onPress={handleEmailLogin}
                    className="items-center justify-center rounded-2xl bg-brand-crimson py-4 active:bg-brand-crimsonDark"
                  >
                    {loading ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                        Sign In
                      </Text>
                    )}
                  </Pressable>
                </>
              ) : (
                <>
                  <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Mobile Number
                  </Text>
                  <View className="mb-4 flex-row items-center rounded-2xl border border-slate-200 bg-slate-50 px-3.5">
                    <Phone color="#64748B" size={18} />
                    <TextInput
                      className="ml-2.5 flex-1 py-3.5 text-sm font-medium text-brand-ink"
                      placeholder="+919876543210"
                      placeholderTextColor="#94A3B8"
                      keyboardType="phone-pad"
                      value={phone}
                      onChangeText={setPhone}
                    />
                  </View>

                  {otpSent ? (
                    <>
                      <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                        Verification Code
                      </Text>
                      <TextInput
                        className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-center text-base font-extrabold tracking-widest text-brand-ink"
                        placeholder="6-digit OTP"
                        placeholderTextColor="#94A3B8"
                        keyboardType="number-pad"
                        maxLength={6}
                        value={otp}
                        onChangeText={setOtp}
                      />
                      <Pressable
                        disabled={loading}
                        onPress={handleVerifyOtp}
                        className="items-center justify-center rounded-2xl bg-brand-crimson py-4"
                      >
                        {loading ? (
                          <ActivityIndicator color="#FFFFFF" />
                        ) : (
                          <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                            Verify & Sign In
                          </Text>
                        )}
                      </Pressable>
                    </>
                  ) : (
                    <Pressable
                      disabled={loading}
                      onPress={handleSendOtp}
                      className="items-center justify-center rounded-2xl bg-brand-crimson py-4"
                    >
                      {loading ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                          Send Verification Code
                        </Text>
                      )}
                    </Pressable>
                  )}
                </>
              )}

              <View className="mt-6 flex-row items-center justify-center gap-1.5">
                <Text className="text-xs text-slate-500">New to TechStood?</Text>
                <Link href={"/signup" as Href} asChild>
                  <Pressable>
                    <Text className="text-xs font-extrabold text-brand-crimson">
                      Create Student Account
                    </Text>
                  </Pressable>
                </Link>
              </View>

              <View className="mt-4 flex-row flex-wrap items-center justify-center gap-2 border-t border-slate-100 pt-4">
                <Pressable
                  onPress={() => router.push('/legal?tab=privacy' as Href)}
                >
                  <Text className="text-[11px] font-semibold text-slate-500 underline">
                    Privacy Policy
                  </Text>
                </Pressable>
                <Text className="text-[11px] text-slate-300">•</Text>
                <Pressable
                  onPress={() => router.push('/legal?tab=terms' as Href)}
                >
                  <Text className="text-[11px] font-semibold text-slate-500 underline">
                    Terms of Service
                  </Text>
                </Pressable>
                <Text className="text-[11px] text-slate-300">•</Text>
                <Pressable
                  onPress={() => router.push('/legal?tab=connect' as Href)}
                >
                  <Text className="text-[11px] font-semibold text-slate-500 underline">
                    Support
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Forgot Password Modal */}
      <Modal
        visible={resetVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setResetVisible(false)}
      >
        <View className="flex-1 items-center justify-center bg-slate-950/60 px-5">
          <View className="w-full max-w-md rounded-3xl bg-white p-6">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-extrabold text-brand-ink">
                Reset Password
              </Text>
              <Pressable onPress={() => setResetVisible(false)}>
                <X color="#64748B" size={18} />
              </Pressable>
            </View>
            <Text className="mt-1.5 text-xs text-slate-500">
              Enter your registered email address to receive a password reset
              link.
            </Text>
            <TextInput
              value={resetEmail}
              onChangeText={setResetEmail}
              placeholder="name@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-brand-ink"
            />
            <Pressable
              onPress={handleForgotPassword}
              disabled={resetBusy}
              className="mt-4 items-center rounded-2xl bg-brand-crimson py-3.5"
            >
              {resetBusy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-xs font-extrabold uppercase text-white">
                  Send Reset Email
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>
    </ScreenSafeArea>
  );
}

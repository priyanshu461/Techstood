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
import { Link } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Eye, EyeOff, Flame, Lock, Mail, Phone } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';

type AuthMode = 'email' | 'phone';

export default function LoginScreen() {
  const [mode, setMode] = useState<AuthMode>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [phone, setPhone] = useState('+91');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleEmailLogin = async () => {
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Please enter both email and password.');
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) setErrorMsg(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (phone.trim().length < 10) {
      setErrorMsg('Enter a valid phone number with country code (e.g. +919876543210).');
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        phone: phone.trim(),
      });
      if (error) {
        setErrorMsg(error.message);
      } else {
        setOtpSent(true);
        setInfoMsg('OTP sent! Enter the 6-digit code below.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setErrorMsg(null);
    if (!otp.trim()) {
      setErrorMsg('Please enter the verification OTP.');
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.verifyOtp({
        phone: phone.trim(),
        token: otp.trim(),
        type: 'sms',
      });
      if (error) setErrorMsg(error.message);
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
          {/* Editorial Top Brand Header */}
          <View className="mb-6 items-start">
            <View className="mb-3 flex-row items-center gap-2.5">
              <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-crimson shadow-sm">
                <Flame color="#FFFFFF" size={24} />
              </View>
              <View>
                <Text className="text-2xl font-extrabold tracking-tight text-brand-ink">
                  TechStood
                </Text>
                <Text className="text-xs font-bold uppercase tracking-wider text-brand-crimson">
                  Live Batches • Daily Notes
                </Text>
              </View>
            </View>
            <Text className="text-2xl font-extrabold text-brand-ink">
              Apni Taiyaari Shuru Karein
            </Text>
            <Text className="mt-1 text-sm text-brand-muted">
              Sign in to join live interactive classes, HD lectures & PDFs.
            </Text>
          </View>

          {/* Main Auth Card */}
          <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
            {/* Mode Switcher */}
            <View className="mb-5 flex-row rounded-2xl bg-slate-100 p-1">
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
                    mode === 'email' ? 'text-brand-crimson' : 'text-brand-muted'
                  }`}
                >
                  Email Login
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
                    mode === 'phone' ? 'text-brand-crimson' : 'text-brand-muted'
                  }`}
                >
                  Phone OTP
                </Text>
              </Pressable>
            </View>

            {errorMsg ? (
              <View className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5">
                <Text className="text-xs font-semibold text-brand-crimsonDark">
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
                <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-brand-muted">
                  Email Address
                </Text>
                <View className="mb-4 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
                  <Mail color="#64748B" size={18} />
                  <TextInput
                    className="ml-2.5 flex-1 py-3.5 text-sm font-medium text-brand-ink"
                    placeholder="student@techstood.in"
                    placeholderTextColor="#94A3B8"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={email}
                    onChangeText={setEmail}
                  />
                </View>

                <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-brand-muted">
                  Password
                </Text>
                <View className="mb-5 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
                  <Lock color="#64748B" size={18} />
                  <TextInput
                    className="ml-2.5 flex-1 py-3.5 text-sm font-medium text-brand-ink"
                    placeholder="Enter password"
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
                <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-brand-muted">
                  Mobile Number
                </Text>
                <View className="mb-4 flex-row items-center rounded-2xl border border-brand-border bg-slate-50 px-3.5">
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
                    <Text className="mb-1.5 text-xs font-bold uppercase tracking-wider text-brand-muted">
                      Enter OTP
                    </Text>
                    <TextInput
                      className="mb-5 rounded-2xl border border-brand-border bg-slate-50 px-4 py-3.5 text-center text-lg font-extrabold tracking-widest text-brand-ink"
                      placeholder="123456"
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
                          Verify & Continue
                        </Text>
                      )}
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    disabled={loading}
                    onPress={handleSendOtp}
                    className="items-center justify-center rounded-2xl bg-brand-indigo py-4"
                  >
                    {loading ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                        Send OTP
                      </Text>
                    )}
                  </Pressable>
                )}
              </>
            )}
          </View>

          {/* Footer Link */}
          <View className="mt-6 flex-row items-center justify-center gap-1.5">
            <Text className="text-sm text-brand-muted">New to TechStood?</Text>
            <Link href="/(auth)/signup" asChild>
              <Pressable>
                <Text className="text-sm font-extrabold text-brand-crimson">
                  Create Account
                </Text>
              </Pressable>
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

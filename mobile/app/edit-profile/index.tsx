import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { ArrowLeft, Camera, Save, UserCheck } from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { uploadImageAssetToBucket } from '@/lib/storageUpload';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export default function EditProfileScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const fetchProfile = useAuthStore((s) => s.fetchProfile);

  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url ?? '');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);

  const handlePickAvatar = async () => {
    if (!profile?.id) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'image/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;

      setUploadingPhoto(true);
      const url = await uploadImageAssetToBucket({
        bucket: 'avatars',
        folder: profile.id,
        asset: result.assets[0],
      });
      setAvatarUrl(url);

      const { error } = await supabase
        .from('profiles')
        .update({ avatar_url: url })
        .eq('id', profile.id);
      if (error) throw new Error(error.message);

      await fetchProfile(profile.id);
      Alert.alert('Photo Updated', 'Your profile photo is now live.');
    } catch (error) {
      Alert.alert(
        'Photo Upload Failed',
        error instanceof Error
          ? error.message
          : 'Make sure you executed setup_all.sql so the avatars bucket exists.',
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSave = async () => {
    if (!profile?.id) return;
    if (!fullName.trim()) {
      Alert.alert('Name Required', 'Please enter your full name.');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: fullName.trim(),
          phone: phone.trim() || null,
          avatar_url: avatarUrl.trim() || null,
        })
        .eq('id', profile.id);
      if (error) throw new Error(error.message);

      await fetchProfile(profile.id);
      Alert.alert('Profile Saved', 'Your details have been updated.');
      router.back();
    } catch (error) {
      Alert.alert(
        'Update Failed',
        error instanceof Error ? error.message : 'Unable to save profile.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveShell
      title="Edit Profile"
      subtitle="Update your name, contact number & photo"
      rightSlot={
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-xl bg-slate-100"
        >
          <ArrowLeft color="#0F172A" size={18} />
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <View className="mx-auto w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-6">
          <View className="items-center">
            <View className="relative">
              {avatarUrl ? (
                <Image
                  source={{ uri: avatarUrl }}
                  style={{ width: 96, height: 96, borderRadius: 48 }}
                  resizeMode="cover"
                  className="h-24 w-24 rounded-full bg-slate-200"
                />
              ) : (
                <View className="h-24 w-24 items-center justify-center rounded-full bg-brand-crimson">
                  <Text className="text-2xl font-extrabold text-white">
                    {(fullName || profile?.email || 'U')
                      .slice(0, 2)
                      .toUpperCase()}
                  </Text>
                </View>
              )}
              <Pressable
                onPress={handlePickAvatar}
                disabled={uploadingPhoto}
                className="absolute bottom-0 right-0 h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-brand-ink"
              >
                {uploadingPhoto ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Camera color="#FFFFFF" size={16} />
                )}
              </Pressable>
            </View>
            <Pressable onPress={handlePickAvatar} className="mt-2.5">
              <Text className="text-xs font-extrabold text-brand-crimson">
                {uploadingPhoto ? 'Uploading photo...' : 'Change Profile Photo'}
              </Text>
            </Pressable>
          </View>

          <Text className="mt-6 text-xs font-bold uppercase text-slate-500">
            Email Address (Verified)
          </Text>
          <View className="mt-1.5 rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3">
            <Text className="text-sm font-semibold text-slate-600">
              {profile?.email || 'Not set'}
            </Text>
          </View>

          <Text className="mt-4 text-xs font-bold uppercase text-slate-500">
            Account Role
          </Text>
          <View className="mt-1.5 flex-row items-center gap-2 rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3">
            <UserCheck color="#D9232D" size={16} />
            <Text className="text-sm font-extrabold uppercase text-brand-ink">
              {profile?.role ?? 'student'}
            </Text>
          </View>

          <Text className="mt-4 text-xs font-bold uppercase text-slate-500">
            Full Name
          </Text>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Enter your full name"
            className="mt-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-brand-ink"
          />

          <Text className="mt-4 text-xs font-bold uppercase text-slate-500">
            Phone Number
          </Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="+91 98765 43210"
            keyboardType="phone-pad"
            className="mt-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-brand-ink"
          />

          <Pressable
            onPress={handleSave}
            disabled={saving}
            className="mt-6 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-crimson py-3.5"
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Save color="#FFFFFF" size={17} />
                <Text className="text-sm font-extrabold text-white">
                  Save Changes
                </Text>
              </>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </ResponsiveShell>
  );
}

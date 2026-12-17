import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  Text,
  View,
} from 'react-native';
import {
  Bell,
  Camera,
  Image as ImageIcon,
  Mic,
  ShieldCheck,
} from 'lucide-react-native';
import {
  markPermissionsPromptShown,
  requestAllAppPermissions,
} from '@/lib/permissions';

interface PermissionsPromptModalProps {
  visible: boolean;
  onDismiss: () => void;
}

const PERMISSION_ITEMS = [
  {
    icon: Bell,
    title: 'Notifications',
    desc: 'Instant alerts when live classes start, mock tests publish, or doubts are answered.',
  },
  {
    icon: Camera,
    title: 'Camera',
    desc: 'Join two-way stage video sessions and upload crisp photos of your study doubts.',
  },
  {
    icon: Mic,
    title: 'Microphone',
    desc: 'Speak directly with faculty when promoted on stage during interactive live sessions.',
  },
  {
    icon: ImageIcon,
    title: 'Photos & Storage',
    desc: 'Save class PDF notes offline and update your profile picture or batch thumbnails.',
  },
];

export const PermissionsPromptModal: React.FC<PermissionsPromptModalProps> = ({
  visible,
  onDismiss,
}) => {
  const [requesting, setRequesting] = useState(false);

  const handleAllow = async () => {
    setRequesting(true);
    try {
      await requestAllAppPermissions();
      await markPermissionsPromptShown();
    } finally {
      setRequesting(false);
      onDismiss();
    }
  };

  const handleSkip = async () => {
    await markPermissionsPromptShown();
    onDismiss();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleSkip}
    >
      <View className="flex-1 items-center justify-center bg-slate-950/70 px-5">
        <View className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl">
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-red-50">
            <ShieldCheck color="#D9232D" size={26} />
          </View>

          <Text className="mt-4 text-xl font-extrabold text-brand-ink">
            Enable Essential App Permissions
          </Text>
          <Text className="mt-1 text-xs leading-5 text-slate-600">
            Grant access so live classes, voice interactions, doubt uploads, and
            study notifications work seamlessly. You can change these anytime in
            Settings.
          </Text>

          <View className="mt-4 gap-3">
            {PERMISSION_ITEMS.map((item) => {
              const IconComp = item.icon;
              return (
                <View
                  key={item.title}
                  className="flex-row items-start gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3"
                >
                  <View className="mt-0.5 h-8 w-8 items-center justify-center rounded-xl bg-white">
                    <IconComp color="#D9232D" size={16} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-extrabold text-brand-ink">
                      {item.title}
                    </Text>
                    <Text className="mt-0.5 text-[11px] leading-4 text-slate-500">
                      {item.desc}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>

          <Pressable
            onPress={handleAllow}
            disabled={requesting}
            className="mt-5 flex-row items-center justify-center rounded-2xl bg-brand-crimson py-3.5"
          >
            {requesting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text className="text-sm font-extrabold text-white">
                Allow Permissions
              </Text>
            )}
          </Pressable>

          <Pressable
            onPress={handleSkip}
            disabled={requesting}
            className="mt-2.5 items-center py-2"
          >
            <Text className="text-xs font-bold text-slate-500">
              Not Now, Continue
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

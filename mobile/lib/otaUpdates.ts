import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

const DISMISSED_OTA_KEY = 'techstood_dismissed_ota_update_id_v1';

export type OtaCheckTrigger = 'startup' | 'manual' | 'foreground';

export interface OtaCheckOutcome {
  status:
    | 'no-update'
    | 'ready-to-reload'
    | 'dismissed'
    | 'unavailable-in-dev'
    | 'rollback-to-embedded'
    | 'error';
  updateId?: string;
  description?: string;
  isMandatory?: boolean;
  errorMessage?: string;
}

const extractMetadataInfo = (
  manifest: unknown,
): { description?: string; isMandatory: boolean } => {
  if (!manifest || typeof manifest !== 'object') {
    return { isMandatory: false };
  }
  const m = manifest as {
    metadata?: Record<string, unknown>;
    extra?: { expoClient?: { extra?: Record<string, unknown> }; message?: string };
  };
  const message =
    typeof m.metadata?.message === 'string'
      ? m.metadata.message
      : typeof m.extra?.message === 'string'
        ? m.extra.message
        : undefined;
  const mandatoryFlag =
    m.metadata?.mandatory === true ||
    m.metadata?.mandatory === 'true' ||
    Boolean(message && /\[mandatory\]/i.test(message));

  return {
    description: message
      ? message.replace(/\[mandatory\]/gi, '').trim()
      : undefined,
    isMandatory: mandatoryFlag,
  };
};

export const getOtaDiagnostics = () => ({
  isEnabled: Updates.isEnabled,
  channel: Updates.channel || (__DEV__ ? 'development' : 'default'),
  runtimeVersion: Updates.runtimeVersion || '1.0.0',
  updateId: Updates.updateId || 'embedded',
  isEmergencyLaunch: Updates.isEmergencyLaunch,
  emergencyLaunchReason: Updates.emergencyLaunchReason ?? null,
});

export const dismissOptionalOtaUpdate = async (
  updateId?: string,
): Promise<void> => {
  if (!updateId) return;
  try {
    await AsyncStorage.setItem(DISMISSED_OTA_KEY, updateId);
  } catch {
    // ignore storage failure
  }
};

/**
 * Checks for compatible EAS Over-The-Air updates non-blockingly and downloads
 * in the background using official `expo-updates` APIs.
 */
export const checkAndFetchOtaUpdate = async (
  trigger: OtaCheckTrigger,
): Promise<OtaCheckOutcome> => {
  if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) {
    return { status: 'unavailable-in-dev' };
  }

  try {
    const checkResult = await Updates.checkForUpdateAsync();

    if (checkResult.isRollBackToEmbedded) {
      await Updates.fetchUpdateAsync();
      return {
        status: 'rollback-to-embedded',
        description:
          'A recovery update is ready to restore the last verified bundle.',
        isMandatory: true,
      };
    }

    if (!checkResult.isAvailable) {
      return { status: 'no-update' };
    }

    const updateId = checkResult.manifest?.id ?? 'latest-ota';
    const meta = extractMetadataInfo(checkResult.manifest);

    if (trigger !== 'manual' && !meta.isMandatory) {
      const dismissedId = await AsyncStorage.getItem(DISMISSED_OTA_KEY);
      if (dismissedId && dismissedId === updateId) {
        return { status: 'dismissed', updateId };
      }
    }

    const fetchResult = await Updates.fetchUpdateAsync();
    if (!fetchResult.isNew && !fetchResult.manifest) {
      return { status: 'no-update' };
    }

    return {
      status: 'ready-to-reload',
      updateId,
      description:
        meta.description ||
        'Performance improvements, classroom fixes, and the latest features are ready.',
      isMandatory: meta.isMandatory,
    };
  } catch (err) {
    return {
      status: 'error',
      errorMessage:
        err instanceof Error
          ? err.message
          : 'Unable to check for updates. Check your internet connection.',
    };
  }
};

export const reloadIntoDownloadedOta = async (): Promise<void> => {
  if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) {
    return;
  }
  await Updates.reloadAsync();
};


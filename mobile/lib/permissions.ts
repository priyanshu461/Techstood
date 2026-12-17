import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Linking,
  PermissionsAndroid,
  Platform,
  type Permission,
} from 'react-native';

export type PermissionKey = 'notifications' | 'camera' | 'microphone' | 'photos';

export type PermissionStatusValue =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'unsupported';

export type PermissionStatusMap = Record<PermissionKey, PermissionStatusValue>;

const ONBOARDED_KEY = 'techstood_permissions_prompted_v1';

export const hasShownPermissionsPrompt = async (): Promise<boolean> => {
  try {
    const val = await AsyncStorage.getItem(ONBOARDED_KEY);
    return val === '1';
  } catch {
    return false;
  }
};

export const markPermissionsPromptShown = async (): Promise<void> => {
  try {
    await AsyncStorage.setItem(ONBOARDED_KEY, '1');
  } catch {
    // ignore storage failures
  }
};

const getAndroidMediaPermission = (): Permission | undefined => {
  const version = typeof Platform.Version === 'number' ? Platform.Version : 33;
  if (version >= 33 && PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES) {
    return PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES;
  }
  return PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;
};

export const checkAppPermissions = async (): Promise<PermissionStatusMap> => {
  if (Platform.OS === 'android') {
    const version = typeof Platform.Version === 'number' ? Platform.Version : 33;
    const cameraPerm = PermissionsAndroid.PERMISSIONS.CAMERA;
    const audioPerm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    const mediaPerm = getAndroidMediaPermission();
    const notifPerm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;

    const camera = cameraPerm
      ? await PermissionsAndroid.check(cameraPerm)
      : false;
    const microphone = audioPerm
      ? await PermissionsAndroid.check(audioPerm)
      : false;
    const photos = mediaPerm
      ? await PermissionsAndroid.check(mediaPerm)
      : true;

    let notifications: PermissionStatusValue = 'granted';
    if (version >= 33 && notifPerm) {
      const granted = await PermissionsAndroid.check(notifPerm);
      notifications = granted ? 'granted' : 'prompt';
    }

    return {
      notifications,
      camera: camera ? 'granted' : 'prompt',
      microphone: microphone ? 'granted' : 'prompt',
      photos: photos ? 'granted' : 'prompt',
    };
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    let notifications: PermissionStatusValue = 'unsupported';
    if ('Notification' in window) {
      notifications =
        Notification.permission === 'granted'
          ? 'granted'
          : Notification.permission === 'denied'
            ? 'denied'
            : 'prompt';
    }

    let camera: PermissionStatusValue = 'prompt';
    let microphone: PermissionStatusValue = 'prompt';
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const cam = await navigator.permissions.query({
          name: 'camera' as PermissionName,
        });
        camera = cam.state as PermissionStatusValue;
      } catch {
        camera = 'prompt';
      }
      try {
        const mic = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        microphone = mic.state as PermissionStatusValue;
      } catch {
        microphone = 'prompt';
      }
    }

    return {
      notifications,
      camera,
      microphone,
      photos: 'granted',
    };
  }

  return {
    notifications: 'prompt',
    camera: 'prompt',
    microphone: 'prompt',
    photos: 'prompt',
  };
};

export const requestAllAppPermissions = async (): Promise<PermissionStatusMap> => {
  if (Platform.OS === 'android') {
    const version = typeof Platform.Version === 'number' ? Platform.Version : 33;
    const cameraPerm = PermissionsAndroid.PERMISSIONS.CAMERA;
    const audioPerm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    const photoPerm = getAndroidMediaPermission();
    const notifPerm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;

    const toRequest: Permission[] = [cameraPerm, audioPerm, photoPerm].filter(
      (p): p is Permission => Boolean(p),
    );
    if (version >= 33 && notifPerm) {
      toRequest.push(notifPerm);
    }

    const res =
      toRequest.length > 0
        ? await PermissionsAndroid.requestMultiple(toRequest)
        : ({} as Record<string, string>);

    const mapVal = (
      perm: Permission | undefined,
    ): PermissionStatusValue => {
      if (!perm) return 'granted';
      const result = res[perm];
      return result === PermissionsAndroid.RESULTS.GRANTED
        ? 'granted'
        : result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
          ? 'denied'
          : 'prompt';
    };

    return {
      notifications: version >= 33 ? mapVal(notifPerm) : 'granted',
      camera: mapVal(cameraPerm),
      microphone: mapVal(audioPerm),
      photos: mapVal(photoPerm),
    };
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if ('Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // ignore notification denial
      }
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: true,
        });
        stream.getTracks().forEach((track) => track.stop());
      } catch {
        // user may decline or no webcam/mic connected
      }
    }

    return checkAppPermissions();
  }

  await Linking.openSettings();
  return checkAppPermissions();
};

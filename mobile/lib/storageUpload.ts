import type * as DocumentPicker from 'expo-document-picker';
import { supabase } from '@/lib/supabase';

/**
 * Uploads an image asset selected via `expo-document-picker` into a Supabase Storage bucket
 * cleanly across Android, iOS, and Desktop Web, and returns its public URL.
 */
export const uploadImageAssetToBucket = async (params: {
  bucket: 'avatars' | 'banners' | 'doubt-images';
  folder: string;
  asset: DocumentPicker.DocumentPickerAsset;
}): Promise<string> => {
  const rawName = params.asset.name || 'image.jpg';
  const ext = rawName.split('.').pop()?.toLowerCase() || 'jpg';
  const safeExt = ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? ext : 'jpg';
  const mime =
    params.asset.mimeType ||
    (safeExt === 'png'
      ? 'image/png'
      : safeExt === 'webp'
        ? 'image/webp'
        : 'image/jpeg');
  const storagePath = `${params.folder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;

  let fileBody: Blob | ArrayBuffer;
  if ('file' in params.asset && params.asset.file) {
    fileBody = params.asset.file as unknown as Blob;
  } else {
    const response = await fetch(params.asset.uri);
    fileBody = await response.arrayBuffer();
  }

  const { error } = await supabase.storage
    .from(params.bucket)
    .upload(storagePath, fileBody, {
      contentType: mime,
      upsert: true,
    });

  if (error) {
    throw new Error(error.message);
  }

  const { data } = supabase.storage
    .from(params.bucket)
    .getPublicUrl(storagePath);

  if (!data?.publicUrl) {
    throw new Error('Could not resolve public URL for uploaded image.');
  }

  return data.publicUrl;
};

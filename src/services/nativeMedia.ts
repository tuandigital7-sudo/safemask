import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Media } from '@capacitor-community/media';
import { Filesystem, Directory } from '@capacitor/filesystem';

/**
 * True 1-Tap Native Photo Picker for iOS & Android Capacitor shells.
 * Opens the native OS Photo Library or Camera directly with ZERO intermediate
 * WebView action sheet ("Photo Library / Take Photo / Choose File").
 *
 * Returns `null` if user cancelled, or `'unsupported'` on Web/PWA so callers
 * can seamlessly fall back to `<input type="file">`.
 */
export async function pickPhotoNativeOneTap(
  source: 'photos' | 'camera'
): Promise<File | null | 'unsupported'> {
  if (!Capacitor.isNativePlatform()) return 'unsupported';

  try {
    const photo = await Camera.getPhoto({
      source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
      resultType: CameraResultType.Uri,
      quality: 96,
      allowEditing: false,
      correctOrientation: true,
      promptLabelCancel: 'Cancel',
    });

    if (!photo.webPath) return null;
    const resp = await fetch(photo.webPath);
    const blob = await resp.blob();
    const ext = (photo.format || 'jpeg').toLowerCase() === 'png' ? 'png' : 'jpg';
    const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
    return new File([blob], `safemask-${Date.now()}.${ext}`, { type: mime });
  } catch (err) {
    const msg = String((err as { message?: string })?.message || '').toLowerCase();
    if (msg.includes('cancel') || msg.includes('no image')) return null;
    return 'unsupported';
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.split(',')[1] || '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * True 1-Tap Native Save Directly to iPhone Photos / Android Gallery (no Share Sheet!).
 * Uses `@capacitor-community/media` writing a temp cache file first for maximum reliability.
 */
export async function saveImageDirectlyToPhotosNative(
  blob: Blob,
  filename: string
): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !blob.type.startsWith('image/')) return false;

  try {
    const safeName = `${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const base64Data = await blobToBase64(blob);
    const written = await Filesystem.writeFile({
      path: safeName,
      data: base64Data,
      directory: Directory.Cache,
    });

    await Media.savePhoto({ path: written.uri });

    // Clean up temporary cache file promptly (Rule 1 zero-accumulation)
    Filesystem.deleteFile({ path: safeName, directory: Directory.Cache }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

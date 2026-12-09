import * as ImagePicker from 'expo-image-picker';

import type { PickedPhoto } from '@/data/api';

/**
 * Opens the phone's photo library, with a crop step in `aspect` (Android; the iPhone crops to
 * a square). Null when the seller cancels. The library needs no permission for photos.
 *
 * `Compatible`: an iPhone hands over a JPEG, not its own HEIC format, which the server (and
 * Android phones) can't show. Quality 0.8 keeps the upload small without visible loss.
 */
export async function pickPhoto(aspect: [number, number]): Promise<PickedPhoto | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: 'images',
    allowsEditing: true,
    aspect,
    quality: 0.8,
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  const asset = result.canceled ? undefined : result.assets?.[0];
  return asset ? { uri: asset.uri, mimeType: asset.mimeType } : null;
}

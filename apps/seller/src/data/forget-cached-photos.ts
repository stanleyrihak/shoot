import 'expo-sqlite/localStorage/install';
import { Image } from 'expo-image';

const KEY = 'shoot.cachedPhotosCleared';

/**
 * Earlier versions let expo-image keep customer photos in its cache on disk, so a finished
 * order still showed them after the server had deleted them. Photos now stay in memory only
 * (`cachePolicy="memory"`); this clears what the old versions left behind, once per phone.
 */
export function forgetCachedPhotosOnce() {
  if (localStorage.getItem(KEY)) return;
  Image.clearDiskCache()
    .then(() => localStorage.setItem(KEY, '1'))
    .catch(() => {
      // Tried again at the next start.
    });
}

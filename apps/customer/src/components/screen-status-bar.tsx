import { useIsFocused } from 'expo-router';
import { StatusBar, type StatusBarStyle } from 'expo-status-bar';

/**
 * The status bar for one screen: light over a camera or a photo, dark on cream. Set only while
 * the screen is in front, because a screen stays mounted under the ones opened after it (a
 * camera under the payment screen), and the last <StatusBar> mounted wins.
 *
 * Not the stack's `statusBarStyle` option: on iOS that needs UIViewControllerBasedStatusBarAppearance
 * set to YES in Info.plist, which Expo Go and Expo's builds set to NO. react-native-screens then
 * shows an error. expo-status-bar works with NO, on both platforms.
 */
export function ScreenStatusBar({ style }: { style: StatusBarStyle }) {
  const focused = useIsFocused();
  return focused ? <StatusBar style={style} /> : null;
}

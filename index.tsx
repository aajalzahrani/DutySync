import 'react-native-gesture-handler';
import './app/notifications/manpowerNativeBackgroundTask';
import { registerRootComponent } from 'expo';
import App from './App';
import { registerManpowerNativeActions } from './app/notifications/manpowerNativeActions';
import { registerManpowerBackgroundTask } from './app/notifications/manpowerNativeBackgroundTask';
void registerManpowerNativeActions();
void registerManpowerBackgroundTask().catch(() => undefined);

registerRootComponent(App);

import 'react-native-gesture-handler';
/**
 * @format
 */

import { AppRegistry } from 'react-native';
import App from './App';
import { setUpBackgroundPush } from './src/utils/pushNotification';
import { name as appName } from './app.json';
import { ErrorBoundary } from './ErrorBoundary';

const Root = () => (
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

setUpBackgroundPush();

AppRegistry.registerComponent(appName, () => Root);

import { registerRootComponent } from 'expo';
import './src/setup';
import './src/background'; // background tasks must be registered before the app renders
import App from './src/App';
registerRootComponent(App);

import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { applyAppearanceToDocument, getSavedAppearance } from './lib/theme';

applyAppearanceToDocument(getSavedAppearance());
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);

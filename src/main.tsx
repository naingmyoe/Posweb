import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyAppearanceToDocument, getSavedAppearance } from './lib/theme';

applyAppearanceToDocument(getSavedAppearance());

createRoot(document.getElementById('root')!).render(<App />);

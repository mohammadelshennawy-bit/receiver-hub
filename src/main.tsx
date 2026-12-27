import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { applyLook, useLook } from './store/look';
import './index.css';

applyLook(useLook.getState());

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

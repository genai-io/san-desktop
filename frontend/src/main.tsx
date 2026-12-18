import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';

// Load Wails v3 native runtime (enables --wails-draggable titlebar dragging & double-click zoom).
const wailsRuntimeURL = '/wails/runtime.js';
void import(/* @vite-ignore */ wailsRuntimeURL).catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

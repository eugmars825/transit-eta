import React from 'react';
import ReactDOM from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './styles/theme.css';
import App from './App';
import { isCapacitorNative } from './lib/storage';

if ('serviceWorker' in navigator && !isCapacitorNative()) {
  window.addEventListener('load', () => {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
    navigator.serviceWorker.register(`${base}/sw.js`).catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

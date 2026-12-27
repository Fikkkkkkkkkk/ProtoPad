import '@wokwi/elements';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './parts/breadboard';
import './parts/componentElement';
import './parts/pico';
import './parts/raspberryPi';
import { startSound } from './sound';
import { startPersistence } from './store/persistence';
import './app.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

startPersistence();
startSound();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

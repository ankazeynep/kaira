import React from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles.css';
import { AppProvider } from './store/AppStore';
import { UIProvider } from './ui/ui';
import { Shell } from './ui/Shell';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppProvider>
      <UIProvider>
        <Shell />
      </UIProvider>
    </AppProvider>
  </React.StrictMode>,
);

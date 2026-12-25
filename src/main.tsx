import '@fontsource-variable/archivo/standard.css';
import { type ComponentType, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = createRoot(document.getElementById('root') as HTMLElement);
const show = (App: ComponentType) =>
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

// The new studio is built beside the old workspace until it can do everything the old one does.
const isStudio = new URLSearchParams(location.search).has('studio');
const { App } = isStudio ? await import('./app/App.tsx') : await import('./App.tsx');
show(App);

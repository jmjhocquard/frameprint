import '@fontsource-variable/archivo/standard.css';
import { type ComponentType, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

/** The new studio is built beside the old workspace until it can do everything the old one does. */
async function start() {
  const isStudio = new URLSearchParams(location.search).has('studio');
  const { App }: { App: ComponentType } = isStudio
    ? await import('./app/App.tsx')
    : await import('./App.tsx');
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
// Not awaited here: a file that shares code with this one would wait for it forever.
void start();

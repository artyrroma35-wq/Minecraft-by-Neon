import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { loadRustCanaryWasm } from './services/rustCanaryWasm.ts';
import './index.css';

// Boot the compiled Rust WebAssembly live logic kernel immediately alongside TS/Three.js rendering
void loadRustCanaryWasm('/wasm/mc_canary.wasm');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

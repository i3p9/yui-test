import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { applyAccent } from './lib/accent'
import { applyTheme } from './lib/theme'

applyAccent()
applyTheme()

// An image that fails to load (a thumbnail deleted from disk, say) leaves its grey box
// instead of the browser's broken-image icon.
for (const type of ['error', 'load']) {
  document.addEventListener(type, (e) => {
    if (e.target instanceof HTMLImageElement) e.target.style.visibility = type === 'error' ? 'hidden' : ''
  }, true)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

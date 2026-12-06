import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/wght.css'
import 'antd/dist/reset.css'
import { App } from './app/App'
import './styles/global.css'


const CHUNK_RELOAD_KEY = 'chunk-reload-at'
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0)
  if (Date.now() - last > 10_000) {
    event.preventDefault()
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
    window.location.reload()
  }
})

const root = document.getElementById('app')

if (!root) {
  throw new Error('Không tìm thấy phần tử gốc của ứng dụng.')
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

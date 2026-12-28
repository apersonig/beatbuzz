import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource-variable/space-grotesk/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import './styles.css'
import { App } from './App'

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(<App />)
}

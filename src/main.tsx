import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import '@fontsource-variable/archivo'
import '@fontsource-variable/archivo/wght-italic.css'
// The optical-size axis gives headings Source Serif's display cut.
import '@fontsource-variable/source-serif-4/opsz.css'
import '@fontsource-variable/source-serif-4/opsz-italic.css'
import './styles/global.css'
import App from './App'

// A data router, so a page with unsaved changes can hold a page change until the reader confirms it (UX-03). Every path
// goes to App, whose own routes choose the screen as before; addresses stay plain paths the server guards (D14).
const router = createBrowserRouter([{ path: '*', element: <App /> }])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)

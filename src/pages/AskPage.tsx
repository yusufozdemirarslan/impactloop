import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useAuth } from '../components/layout/AuthContext'
import { useAskWidget } from '../components/ask/AskWidget'
import { readAskAddress } from '../components/ask/address'

/**
 * /ask (D165). Ask is no longer a page: it lives in the Ask widget, on every screen of the roles that ask. The address
 * keeps working for bookmarks, review notices (/ask?c=<id>&turn=<n>), Home's Start here question (?q=) and sign-in's
 * return: it opens the widget at that conversation or with that question typed in, covering the page (full screen on
 * small screens), and the address becomes the role's home underneath. The server still answers /ask for these roles
 * only, and RoleGate shows Not available to the others (App.tsx).
 */
export default function AskPage() {
  const { search, key } = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const widget = useAskWidget()
  useEffect(() => {
    widget?.openFromAddress(readAskAddress(search), user.home)
    navigate(user.home, { replace: true })
    // Once per arrival at /ask: the widget and the address are both set from it.
  }, [key])
  return null
}

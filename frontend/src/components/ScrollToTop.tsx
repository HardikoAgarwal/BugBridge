import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * New routes should open at the top. The agent shell scrolls `#main` (and ticket pages scroll their
 * own pane); the customer shell scrolls the window. Reset both whenever the path changes.
 */
export function ScrollToTop() {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    const main = document.getElementById('main')
    if (main) main.scrollTop = 0
  }, [pathname])
  return null
}

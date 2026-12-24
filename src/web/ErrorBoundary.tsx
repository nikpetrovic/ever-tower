import { Component } from 'react'
import type { ReactNode } from 'react'

/** Shows what went wrong instead of an empty page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  override render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="starting" role="alert">
        <p>The page ran into a problem: {error.message}</p>
        <p>Your messages are safe. Reload the page to try again.</p>
      </div>
    )
  }
}

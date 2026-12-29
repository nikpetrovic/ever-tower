import { SIGNAL_NAME } from '../shared/signal.ts'

/** A speech bubble, because Signal has no photo. */
export const SignalFace = ({ size }: { size: number }) => (
  <span className="face stranger signal" title={SIGNAL_NAME} style={{ width: size, height: size }}>
    <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6} aria-hidden="true"><path fill="currentColor" d="M12 3c5.2 0 9 3.4 9 7.8s-3.8 7.8-9 7.8c-1 0-2-.1-2.9-.4L4.5 20.5l1-3.8C3.9 15.3 3 13.2 3 10.8 3 6.4 6.8 3 12 3z" /></svg>
  </span>
)

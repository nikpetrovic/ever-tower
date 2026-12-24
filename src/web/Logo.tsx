/** The round tower with its lamp. Same drawing as docs/dev/features/complete/assets/evertower-icon.svg. */
const TOWER = 'M34 17V6Q36.600 5.100 39.200 4.400V8.900L43.400 8V3.500Q46.200 3.100 49 2.900V7.400H55V2.900Q57.800 3.100 60.600 3.500V8L64.800 8.900V4.400Q67.400 5.100 70 6V17Q52 10.600 34 17ZM39 15.500V33M65 15.500V33'

export function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 104 34" aria-hidden="true">
        <defs>
          <radialGradient id="beam" gradientUnits="userSpaceOnUse" cx="72" cy="11" r="34">
            <stop offset="0" stopColor="#9eabb6" />
            <stop offset=".3" stopColor="#aeb9c3" stopOpacity=".85" />
            <stop offset="1" stopColor="#c3ccd4" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path fill="url(#beam)" d="M78.500 10.800 110 19 96 42 75.300 16.500Z" />
        <path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" d={TOWER} />
        <path transform="rotate(30 73 11)" fill="currentColor" stroke="currentColor" strokeLinejoin="round" d="M71.500 9.300H75L78.500 7.600V14.400L75 12.700H71.500Z" />
      </svg>
      <span>EverTower</span>
    </div>
  )
}

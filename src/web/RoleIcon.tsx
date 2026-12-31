import type { ReactNode } from 'react'
import { iconOf } from '../shared/roleGroups.ts'
import type { RoleIcon as Icon } from '../shared/roleGroups.ts'

/** Drawn on a field of 24 by 24. */
const SHAPES: Record<Icon, ReactNode> = {
  helmet: <><path d="M4 16a8 8 0 0 1 16 0" /><path d="M9.5 8.4V13M14.5 8.4V13M9.5 8.2a2.5 2.5 0 0 1 5 0" /><path d="M2.5 16h19v2.5h-19z" /></>,
  talk: <><path d="M3 5h12v8H8l-3.5 3v-3H3z" /><path d="M18 9h3v8h-1.5v3L16 17h-5v-1" /></>,
  magnifier: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5.5 5.5M7.5 10.5a3 3 0 0 1 3-3" /></>,
  pen: <><path d="m4 20 1.2-5L16 4.2a2 2 0 0 1 2.8 0l1 1a2 2 0 0 1 0 2.8L9 18.8z" /><path d="m14 6.2 3.8 3.8M13 20.5h7" /></>,
  clipboard: <><path d="M8.5 5H5v16h14V5h-3.5" /><path d="M8.5 3h7v4h-7z" /><path d="m8.5 14 2.5 2.5 4.5-5" /></>,
  shield: <><path d="M12 2.8 4.5 5.5v6c0 4.6 3.1 7.9 7.5 9.7 4.4-1.8 7.5-5.1 7.5-9.7v-6z" /><path d="m8.7 11.8 2.4 2.4 4.3-4.7" /></>,
  gauge: <><path d="M4.6 18.5a9 9 0 1 1 14.8 0" /><path d="m12 14 4-5" /><circle cx="12" cy="14" r="1.4" /><path d="M6.5 13H5M19 13h-1.5M12 6.5V5" /></>,
  code: <path d="m7.5 7-5 5 5 5M16.5 7l5 5-5 5M13.8 4.5l-3.6 15" />,
  flask: <><path d="M9.5 3v6.2L4 18.6A1.6 1.6 0 0 0 5.4 21h13.2a1.6 1.6 0 0 0 1.4-2.4L14.5 9.2V3M8 3h8" /><path d="M7 15h10" /></>,
  person: <><circle cx="12" cy="4.6" r="1.9" /><path d="M4.5 8.8 10 10v4.5L7.8 21M19.5 8.8 14 10v4.5l2.2 6.5M10 10h4M10 14.5h4" /></>,
  palette: <><path d="M12 3a9 9 0 1 0 0 18c1.6 0 2-1 1.6-2.1-.6-1.6.3-2.9 2-2.9H18a3 3 0 0 0 3-3.2C20.7 7.2 16.8 3 12 3z" /><path d="M7.5 12h.01M9.5 7.800h.01M14.5 7.500h.01" strokeWidth="2.6" /></>,
  compass: <><circle cx="12" cy="5" r="2" /><path d="m11 6.8-5 13.700M13 6.800l5 13.700M7 15.500c3 2 7 2 10 0" /></>,
  database: <><ellipse cx="12" cy="5.5" rx="7.5" ry="2.7" /><path d="M4.5 5.500v13c0 1.5 3.4 2.7 7.5 2.700s7.5-1.2 7.5-2.700v-13M4.5 12c0 1.5 3.4 2.7 7.5 2.700s7.5-1.2 7.5-2.7" /></>,
  chart: <path d="M3.5 3.500v17h17M7.5 16v-4M12 16V7.500M16.5 16v-6" />,
  play: <><circle cx="12" cy="12" r="9" /><path d="m10 8.200 6 3.800-6 3.800z" /></>,
  link: <><circle cx="5" cy="12" r="2.6" /><circle cx="19" cy="5.500" r="2.6" /><circle cx="19" cy="18.500" r="2.6" /><path d="m7.400 10.900 9.200-4.300M7.400 13.100l9.200 4.300" /></>,
  list: <path d="M9.500 6H20M9.500 12H20M9.500 18H20M3.500 6l1.200 1.200L7 4.800M3.500 12l1.200 1.200L7 10.800M3.500 18l1.200 1.200L7 16.800" />,
  telescope: <><path d="m3 13.500 12.500-7 2.500 4.400-12.700 6.600zM15.500 6.500l3-1.700 2.500 4.400-3 1.700M7 9.500" /><path d="M11.500 14.500 8.500 21M12.500 14l3.500 7" /></>,
  seal: <><path d="m12 2.800 2.300 1.900 3-.1.800 2.900 2.500 1.600-1 2.900 1 2.900-2.500 1.600-.8 2.900-3-.1L12 21.200l-2.300-1.900-3 .1-.8-2.900-2.500-1.600 1-2.900-1-2.900 2.500-1.600.8-2.900 3 .1z" /><path d="m8.800 12.200 2.300 2.300 4.300-4.800" /></>,
  briefcase: <><path d="M3 8h18v12H3zM8.5 8V4.500h7V8M3 13h18M12 12v2.5" /></>,
}

export const RoleIcon = ({ role, size = 24 }: { role: string; size?: number }) => (
  <svg className="role-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{SHAPES[iconOf(role)]}</svg>
)

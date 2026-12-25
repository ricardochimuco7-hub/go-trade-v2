import type { SVGProps } from 'react'

export function BrandMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 48 48" width="24" height="24" fill="none" aria-hidden="true" {...props}>
      <path d="M16 15C11.5 8.8 7.4 7 4.5 8.5C4.8 14.3 8.1 18.1 14.5 20" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M32 15C36.5 8.8 40.6 7 43.5 8.5C43.2 14.3 39.9 18.1 33.5 20" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 17L19 13.5L24 15.5L29 13.5L34 17L33 29L24 38L15 29L14 17Z" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18.5 23.5H20M28 23.5H29.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M19.5 29C21.8 31 26.2 31 28.5 29M24 26V28" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  )
}

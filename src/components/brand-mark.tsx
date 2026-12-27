import type { SVGProps } from 'react'

export function BrandMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 48 48"
      width="24"
      height="24"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M29.5 8.5H21.5C13.8 8.5 7.5 14.8 7.5 22.5S13.8 36.5 21.5 36.5H29.5"
        stroke="#C5CDD2"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M22 15.5H39.5M30.75 15.5V37"
        stroke="#B8CAD6"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M34 8.5L40.5 15.5L34 22.5"
        stroke="#6D91A8"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

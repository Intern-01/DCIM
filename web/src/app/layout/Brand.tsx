import type { ReactNode } from "react";

/** The R of RoyceMedia, its stem three servers. Off-white instead of the logo's navy, which would not show on the dark bar. */
function LogoMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 59 60" aria-hidden="true">
      <path fill="#f0f4f8" fillRule="evenodd" d="M0 0H40a18.75 18.75 0 0 1 0 37.5H25.7V26.4H39.2a7.75 7.75 0 0 0 0-15.5H0ZM0 16.4H22.4v12H0Zm13.8 4v4.4h4.3v-4.4ZM0 31.6H22.4v12.2H0Zm13.8 4.1v4.4h4.3v-4.4ZM0 46.9H22.4V60H0Zm13.8 4.1v4.4h4.3V51Z" />
      <path fill="#5c9cc7" d="M25.7 40.7H38.6L57.9 60H40.7L25.7 45Z" />
    </svg>
  );
}

/** Logo, product name and maker at the left of the top bar and the sign-in bar; `wrap` holds logo and name (a link once signed in). */
export function Brand({ wrap }: { wrap: (logo: ReactNode) => ReactNode }) {
  return (
    <>
      {wrap(
        <>
          <LogoMark />
          RoyceDC
        </>,
      )}
      <span className="topbar-sep" aria-hidden="true" />
      <span className="topbar-product">
        <b>DCIM</b>
        <small>by RoyceMedia</small>
      </span>
    </>
  );
}

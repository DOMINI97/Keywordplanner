// Font Awesome is loaded globally from the CDN in app/layout.js (v7.3.1).
// Icons are decorative by default; callers provide accessible labels on the
// surrounding control when the icon carries meaning.
export function Icon({ name, className = "" }) {
  return <i className={`fa-solid fa-${name} ${className}`.trim()} aria-hidden="true" />;
}

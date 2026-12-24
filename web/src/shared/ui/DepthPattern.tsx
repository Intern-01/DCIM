/** Fill of a full-depth item on the face behind it. */
export const DEPTH_FILL = "url(#rack-depth)";

/** Grey stripes for DEPTH_FILL; one in every rack drawing that uses it. */
export function DepthPattern() {
  return (
    <defs>
      <pattern id="rack-depth" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="8" height="8" fill="#e6e9ed" />
        <rect width="3" height="8" fill="#cdd3da" />
      </pattern>
    </defs>
  );
}

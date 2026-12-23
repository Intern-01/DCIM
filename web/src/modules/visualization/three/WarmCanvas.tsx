import { Canvas, useThree } from "@react-three/fiber";
import type { CanvasProps } from "@react-three/fiber";
import { useCallback, useEffect, useState } from "react";
import type { Material } from "three";

/** Draw anyway after this long, should the graphics driver never report that it is done. */
const PATIENCE_MS = 15_000;

/** Has every material's shader compiled in the background, then says so. */
function Warm({ onReady }: { onReady: () => void }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { gl, scene, camera } = get();
    let waiting = new Set<Material>();
    const giveUp = performance.now() + PATIENCE_MS;
    const look = () => {
      for (const m of waiting) {
        const program = (gl.properties.get(m) as { currentProgram?: { isReady: () => boolean } }).currentProgram;
        if (!program || program.isReady()) waiting.delete(m);
      }
      if (waiting.size === 0 || performance.now() > giveUp) onReady();
      else timer = window.setTimeout(look, 30);
    };
    // a moment later: parts that are joined from others are in the scene only after this first pass
    let timer = window.setTimeout(() => {
      waiting = gl.compile(scene, camera);
      look();
    });
    return () => window.clearTimeout(timer);
  }, [get, onReady]);
  return null;
}

function Start({ ready }: { ready: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (ready) invalidate();
  }, [ready, invalidate]);
  return null;
}

/**
 * A canvas that draws on demand, and only once its shaders are ready. Drawing straight away would hold up the whole page for
 * as long as the graphics driver takes to compile them, which is seconds on built-in graphics.
 */
export function WarmCanvas({ children, ...props }: Omit<CanvasProps, "frameloop">) {
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  return (
    <>
      <Canvas {...props} frameloop={ready ? "demand" : "never"}>
        {children}
        <Warm onReady={onReady} />
        <Start ready={ready} />
      </Canvas>
      {ready ? null : <div className="view3d-wait">Loading…</div>}
    </>
  );
}

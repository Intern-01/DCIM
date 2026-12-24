import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useCan } from "@/shared/api/session";
import { ButtonGroup } from "@/shared/ui/Button";

import { elevationKey, setRackPosition } from "../api";
import type { RackElevation as Elevation, RackItem } from "../api";
import { PicturesButton, useDeviceArt } from "./devicePictures";
import { ELEVATION_WIDTH, RackElevation, elevationHeight } from "./RackElevation";
import type { Placing } from "./RackElevation";

export type Face = "front" | "back";

interface RackDrawingProps {
  data: Elevation;
  face: Face;
  /** For the Front / Back buttons; without it the face is chosen elsewhere. */
  onFace?: (face: Face) => void;
  /** The chosen item: outlined, with the others pale. */
  pickedId?: number | null;
  activeId?: number | null;
  onActive?: (id: number | null) => void;
  onOpen?: (id: number) => void;
  /** Click on a free U. */
  onFreeU?: (u: number) => void;
  /** The item whose form is open: a click on the rack moves it in the form. */
  placing?: Placing | null;
  /** A sensor to mark on its face. */
  sensor?: { name: string; position: string } | null;
  /** Nothing in the rack can be moved here. */
  still?: boolean;
}

/** A drawing larger than this looks coarse. */
const MAX_SCALE = 1.2;

/** Flat elevation of a rack, as tall as the space it is given. Dragging an item moves it to another U. */
export function RackDrawing({ data, face, onFace, pickedId, activeId, onActive, onOpen, onFreeU, placing, sensor, still }: RackDrawingProps) {
  const canEdit = useCan("editor");
  const queryClient = useQueryClient();
  const art = useDeviceArt();
  const space = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const natural = elevationHeight(data.totalU);
  useLayoutEffect(() => {
    const el = space.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      if (el.clientHeight > 0) setScale(Math.min(MAX_SCALE, el.clientHeight / natural));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [natural]);
  const move = useMutation({
    mutationFn: ({ item, u }: { item: RackItem; u: number }) =>
      setRackPosition(item.id, { cabinetId: data.cabinetId, uPosition: u, face: item.rails === "both" ? "front" : (item.face ?? face), rails: item.rails }),
    onSuccess: async (saved, { item, u }) => {
      toast.success(`${item.name} moved to U${u}`);
      await queryClient.invalidateQueries({ queryKey: elevationKey(data.cabinetId) });
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      await queryClient.invalidateQueries({ queryKey: ["history", saved.id] });
    },
    onError: async () => {
      await queryClient.invalidateQueries({ queryKey: elevationKey(data.cabinetId) });
    },
  });

  return (
    <div className="rack-drawing" style={{ width: ELEVATION_WIDTH * scale }}>
      {onFace ? (
        <div className="mb-2 flex gap-2">
          <ButtonGroup size="sm" label="Face" value={face} onChange={onFace} options={[{ value: "front", label: "Front" }, { value: "back", label: "Back" }]} />
          <PicturesButton />
        </div>
      ) : null}
      <div ref={space} className="min-h-0 flex-1 overflow-hidden">
        <RackElevation
          scale={scale}
          data={data}
          face={face}
          art={art}
          highlightId={placing?.id ?? pickedId}
          paleOthers={Boolean(pickedId) && !placing}
          activeId={activeId}
          onActive={onActive}
          editable={canEdit && !still && !move.isPending}
          placing={placing}
          sensor={sensor}
          onMove={(item, u) => (placing?.id === item.id ? placing.onPlace(u, face) : move.mutate({ item, u }))}
          onOpen={onOpen ? (item) => onOpen(item.id) : undefined}
          onFreeU={onFreeU}
        />
      </div>
    </div>
  );
}

"use client";

import { Check, MapPin, MousePointer2, Pentagon, Spline, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DrawTool } from "@/features/map/geometry";
import type { Mode } from "@/features/map/state";

type Props = {
  mode: Mode; canCreate: boolean; canUndo: boolean;
  onTool: (tool: DrawTool) => void; onBrowse: () => void; onFinish: () => void; onUndo: () => void; onCancel: () => void;
};

const TOOLS: { tool: DrawTool; label: string; icon: typeof MapPin }[] = [
  { tool: "point", label: "Add point", icon: MapPin },
  { tool: "linestring", label: "Draw line", icon: Spline },
  { tool: "polygon", label: "Draw polygon", icon: Pentagon },
];

const HINTS: Record<DrawTool, string> = {
  point: "Tap or click the map to place the point.",
  linestring: "Tap to add vertices. Press Finish (or tap the last vertex) to end.",
  polygon: "Tap to add corners. Press Finish (or tap the first corner) to close it.",
};

export function DrawToolbar({ mode, canCreate, canUndo, onTool, onBrowse, onFinish, onUndo, onCancel }: Props) {
  const drawing = mode.kind === "draw" ? mode.tool : null;
  const busy = mode.kind === "draft" || mode.kind === "edit";
  return (
    <div role="toolbar" aria-label="Map tools" className="flex flex-col items-center gap-2">
      {drawing ? <p role="status" className="max-w-xs rounded-md bg-foreground px-3 py-1.5 text-center text-xs text-background">{HINTS[drawing]}</p> : null}
      <div className="flex items-center gap-1 rounded-xl border bg-card p-1 shadow-lg">
        <ToolButton label="Browse and select" active={mode.kind === "browse"} disabled={busy} onClick={onBrowse} icon={MousePointer2} />
        {canCreate
          ? TOOLS.map((t) => <ToolButton key={t.tool} label={t.label} active={drawing === t.tool} disabled={busy} onClick={() => onTool(t.tool)} icon={t.icon} />)
          : null}
        {drawing && drawing !== "point" ? (
          <>
            <span aria-hidden="true" className="mx-1 h-6 w-px bg-border" />
            <ToolButton label="Undo last point" disabled={!canUndo} onClick={onUndo} icon={Undo2} />
            <Button type="button" size="sm" onClick={onFinish}><Check aria-hidden="true" />Finish</Button>
          </>
        ) : null}
        {drawing ? <ToolButton label="Cancel drawing" onClick={onCancel} icon={X} /> : null}
      </div>
    </div>
  );
}

function ToolButton({ label, icon: Icon, active, disabled, onClick }: { label: string; icon: typeof MapPin; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <Button
      type="button" variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={active}
      disabled={disabled} onClick={onClick}
      className={cn("size-11", active && "bg-primary text-primary-foreground hover:bg-primary/90")}
    >
      <Icon aria-hidden="true" className="size-5" />
    </Button>
  );
}

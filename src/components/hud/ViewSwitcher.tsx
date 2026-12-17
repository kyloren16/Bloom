import { Box, ClipboardList, Map as MapIcon } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { WorkspaceTab } from "@/types";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { cn } from "@/utils/cn";

const OPTIONS: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> = [
  { id: "map", label: "2D route map", icon: <MapIcon size={14} /> },
  { id: "cockpit", label: "3D cockpit sim", icon: <Box size={14} /> },
  { id: "brief", label: "Trip brief", icon: <ClipboardList size={14} /> },
];

/** Solid segmented control centred over the open workspace area. */
export function ViewSwitcher() {
  const { activeTab, setActiveTab } = useDrishtiStore(
    useShallow((s) => ({ activeTab: s.activeTab, setActiveTab: s.setActiveTab })),
  );
  return (
    <nav
      aria-label="Workspace view"
      className="pointer-events-auto flex items-center gap-0.5 rounded-sm border border-line-strong bg-surface/95 p-1 shadow-none"
    >
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => setActiveTab(o.id)}
          aria-pressed={activeTab === o.id}
          className={cn(
            "flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-3.5 py-1.5 text-xs font-medium transition-colors",
            activeTab === o.id
              ? "cad-hatch border-[#9E8F76] bg-[#1D1A15] font-semibold text-ink hover:border-accent"
              : "border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </nav>
  );
}

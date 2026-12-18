import { Box, ClipboardList, Map as MapIcon } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { WorkspaceTab } from "@/types";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { cn } from "@/utils/cn";

const OPTIONS: Array<{
  id: WorkspaceTab;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}> = [
  { id: "map", label: "2D route map", shortLabel: "Map", icon: <MapIcon size={14} /> },
  { id: "cockpit", label: "3D cockpit sim", shortLabel: "3D Sim", icon: <Box size={14} /> },
  { id: "brief", label: "Trip brief", shortLabel: "Brief", icon: <ClipboardList size={14} /> },
];

/** Solid segmented control centred over the open workspace area. */
export function ViewSwitcher() {
  const { activeTab, setActiveTab } = useDrishtiStore(
    useShallow((s) => ({ activeTab: s.activeTab, setActiveTab: s.setActiveTab })),
  );
  return (
    <nav
      aria-label="Workspace view"
      className="pointer-events-auto flex items-center gap-0.5 rounded-sm border border-line-strong bg-surface/95 p-0.5 shadow-none sm:p-1"
    >
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => setActiveTab(o.id)}
          aria-pressed={activeTab === o.id}
          className={cn(
            "flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors sm:px-3.5 sm:py-1.5 sm:text-xs",
            activeTab === o.id
              ? "cad-hatch border-[#9E8F76] bg-[#1D1A15] font-semibold text-ink hover:border-accent"
              : "border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
          )}
        >
          {o.icon}
          <span className="hidden sm:inline">{o.label}</span>
          <span className="sm:hidden">{o.shortLabel}</span>
        </button>
      ))}
    </nav>
  );
}

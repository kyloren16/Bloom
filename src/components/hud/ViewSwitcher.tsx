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
      className="pointer-events-auto flex items-center rounded-full border border-line bg-surface p-1 shadow-none"
    >
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => setActiveTab(o.id)}
          aria-pressed={activeTab === o.id}
          className={cn(
            "flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm transition-colors",
            activeTab === o.id
              ? "bg-accent font-semibold text-canvas hover:bg-accent-hover"
              : "font-medium text-ink-2 hover:text-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </nav>
  );
}

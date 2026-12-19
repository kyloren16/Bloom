import { ChevronDown, Gauge, Sigma, SunMedium } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { BLUEPRINTS } from "./vehicleBlueprints";
import { VEHICLE_SPECS } from "@/utils/physics";
import type { HeadlightMode, VehicleClass } from "@/types";
import { cn } from "@/utils/cn";
import { BeamBreakdown, ScatteringEquations } from "./BeamBreakdown";
import { StoppingBreakdown, StoppingEquations } from "./StoppingBreakdown";

interface LandingEditorialProps {
  vehicleClass: VehicleClass;
  onSelectVehicle: (vehicle: VehicleClass) => void;
  section1Ref: React.RefObject<HTMLElement | null>;
  section1CardsRef: React.RefObject<HTMLDivElement | null>;
  section2Ref: React.RefObject<HTMLElement | null>;
  activeStage: 0 | 1 | 2;
  headlightMode: Exclude<HeadlightMode, "off">;
  onSelectHeadlight: (mode: Exclude<HeadlightMode, "off">) => void;
  onScrollTop: () => void;
}

function EditorialPanel({ label, title, equations, children }: {
  label: ReactNode;
  title: string;
  equations: ReactNode;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const equationsId = useId();

  return (
    <div className="pointer-events-auto relative rounded-md border border-line bg-[#111114]/95 select-text">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5 sm:py-4">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[#E6A259]">
            {label}
          </div>
          <h2 className="mt-2 font-display text-2xl leading-tight text-ink sm:text-3xl">{title}</h2>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={equationsId}
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-2 rounded-sm border border-line-strong bg-surface-2 px-3 py-2 text-xs font-medium text-ink hover:bg-surface-3"
        >
          <Sigma size={14} className="text-[#E6A259]" />
          {expanded ? "Hide equations" : "View equations"}
          <ChevronDown size={14} className={cn("transition-transform", expanded && "rotate-180")} />
        </button>
      </div>
      <div id={equationsId} hidden={!expanded} className="border-b border-line bg-[#0C0C0D]">
        <dl className="grid gap-5 p-4 text-xs leading-relaxed text-ink-2 sm:grid-cols-2 sm:p-6 lg:grid-cols-3 [&_dd]:mt-1.5 [&_dd]:font-mono [&_dd]:text-ink">
          {equations}
        </dl>
      </div>
      <div className="editorial-columns grid sm:grid-cols-2 lg:grid-cols-[1.24fr_1fr_1.08fr]">
        {children}
      </div>
    </div>
  );
}

export function LandingEditorial({
  vehicleClass,
  onSelectVehicle,
  section1Ref,
  section1CardsRef,
  section2Ref,
  activeStage,
  headlightMode,
  onSelectHeadlight,
  onScrollTop,
}: LandingEditorialProps) {
  const model = BLUEPRINTS[vehicleClass];
  return (
    <div className="pointer-events-none relative">
      {/* ---------------- SECTION 1: VEHICLE STOPPING PHYSICS & FRICTION ---------------- */}
      <section
        ref={section1Ref}
        className="relative flex min-h-[115vh] flex-col justify-between px-6 pb-20 pt-24 sm:px-8"
      >
        {/* CAD Spec Corner Blocks + Dimension Callouts matching Blueprint Aesthetic */}
        <div
          className={cn(
            "mx-auto flex w-full max-w-[1180px] items-start justify-between transition-opacity duration-500",
            activeStage === 1 ? "opacity-100" : "opacity-0",
          )}
        >
          <div className="rounded-sm border border-[#3A352B] bg-[#0C0C0D]/80 px-2.5 py-1.5 font-mono tnum text-[10px] leading-relaxed text-[#B9AA8B]">
            <div>{model.code} · {VEHICLE_SPECS[vehicleClass].label}</div>
            <div>Length &nbsp;{model.length} mm</div>
            <div>Width &nbsp;&nbsp;{model.width} mm</div>
            <div>Height &nbsp;{model.height} mm</div>
          </div>

          <div className="hidden flex-wrap justify-end gap-2 sm:mr-52 sm:flex">
            {[...model.features, `${model.axles[model.axles.length - 1] - model.axles[0]} mm wheelbase`].map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#3A352B] bg-[#0C0C0D]/85 px-2 py-1 font-mono tnum text-[10px] text-[#D8C9A9]"
              >
                <span className="h-1.5 w-1.5 rounded-[1px] bg-[#E5987E]" />
                {tag}
              </span>
            ))}
          </div>
        </div>

        <div ref={section1CardsRef} className="mx-auto mt-auto w-full max-w-[1110px] pt-[52vh]">
          <EditorialPanel
            label={<><Gauge size={14} /> 01 / Stopping-distance physics</>}
            title="Never overdrive what you can actually see."
            equations={<StoppingEquations />}
          >
            <StoppingBreakdown vehicleClass={vehicleClass} onSelectVehicle={onSelectVehicle} />
          </EditorialPanel>
        </div>
      </section>

      {/* ---------------- SECTION 2: ATMOSPHERIC FOG FLOW, HEADLIGHTS & SENSOR FUSION ---------------- */}
      <section
        ref={section2Ref}
        className="relative flex min-h-[135vh] flex-col justify-between px-6 pb-20 pt-24 sm:px-8"
      >
        {/* Top Atmospheric CAD Header & Legend Callouts matching Image 2 */}
        <div
          className={cn(
            "mx-auto flex w-full max-w-[1180px] flex-wrap items-start justify-between gap-3 transition-opacity duration-500",
            activeStage === 2 ? "opacity-100" : "opacity-0",
          )}
        >
          <div>
            <div className="font-mono text-xs font-medium tracking-wide text-[#E8DEC8]">
              Fog and Atmospheric Flow
            </div>
            <div className="mt-1 flex flex-wrap gap-1.5 font-mono tnum text-[10px]">
              {[
                "P-09 Particle Density",
                "V-01 Vapor Flow Velocity",
                "T-05 Turbulence Zone",
                "D-03 Dew Point Boundary",
                "M-02 Dense Fog Boundary",
              ].map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-sm border border-[#3A352B] bg-[#0C0C0D]/80 px-2 py-0.5 text-[#C9BA9B]"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#E5987E]" />
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-sm border border-[#3A352B] bg-[#0C0C0D]/85 px-2.5 py-1.5 font-mono tnum text-[10px] leading-relaxed text-[#B9AA8B] sm:mr-52">
            <div>Scale 1:250 · Span 320 m</div>
            <div>RH 98.4% · Boundary 62–85 m</div>
            <div className="text-[#E5987E]">VISIBILITY &lt; 30 m · PM 10–15 µm</div>
          </div>
        </div>

        <div className="mx-auto mt-auto w-full max-w-[1110px] pt-[48vh]">
          <EditorialPanel
            label={<><SunMedium size={14} /> 02 / Headlight scattering in fog</>}
            title="How beam color and angle change what you see."
            equations={<ScatteringEquations />}
          >
            <BeamBreakdown
              vehicleClass={vehicleClass}
              headlightMode={headlightMode}
              onSelectHeadlight={onSelectHeadlight}
              onScrollTop={onScrollTop}
            />
          </EditorialPanel>
        </div>
      </section>
    </div>
  );
}

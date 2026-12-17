import { ArrowUp, Cpu, Database, Eye, Gauge, Layers, Radio, ShieldAlert, SunMedium } from "lucide-react";
import type { HeadlightMode } from "@/types";
import { cn } from "@/utils/cn";

interface LandingEditorialProps {
  section1Ref: React.RefObject<HTMLElement | null>;
  section2Ref: React.RefObject<HTMLElement | null>;
  activeStage: 0 | 1 | 2;
  headlightMode: Exclude<HeadlightMode, "off">;
  onSelectHeadlight: (mode: Exclude<HeadlightMode, "off">) => void;
  onScrollTop: () => void;
}

const HEADLIGHT_DEMOS: Array<{
  id: Exclude<HeadlightMode, "off">;
  label: string;
  kelvin: string;
  swatch: string;
  activeCls: string;
  summary: string;
}> = [
  {
    id: "low",
    label: "Low Beam",
    kelvin: "4300K",
    swatch: "#FFE082",
    activeCls: "border-[#FFE082]/70 bg-[#332B18] text-[#FFF3C4]",
    summary:
      "Angled −3.6° downward with a sharp horizontal cut-line below eye height, limiting upward droplet illumination while illuminating lane markings.",
  },
  {
    id: "high",
    label: "High Beam",
    kelvin: "6000K",
    swatch: "#93C5FD",
    activeCls: "border-[#93C5FD]/70 bg-[#18293D] text-[#DBEAFE]",
    summary:
      "Aimed +1.2° into the dense condensation layer with cool blue-rich spectrum. Mie retro-reflection (18% back lobe) creates a blinding white glare veil.",
  },
  {
    id: "fog",
    label: "Yellow Fog",
    kelvin: "3000K",
    swatch: "#FBBF24",
    activeCls: "border-[#FBBF24]/80 bg-[#38270D] text-[#FDE68A]",
    summary:
      "Mounted low (0.38 m) at −7.5° pitch with amber 3000K output, slipping underneath the D-03 dew-point boundary and cutting short-wavelength Rayleigh scatter.",
  },
];

export function LandingEditorial({
  section1Ref,
  section2Ref,
  activeStage,
  headlightMode,
  onSelectHeadlight,
  onScrollTop,
}: LandingEditorialProps) {
  const activeBeam = HEADLIGHT_DEMOS.find((h) => h.id === headlightMode) ?? HEADLIGHT_DEMOS[0];

  return (
    <div className="pointer-events-none relative">
      {/* ---------------- SECTION 1: VEHICLE STOPPING PHYSICS & FRICTION ---------------- */}
      <section
        ref={section1Ref}
        className="relative flex min-h-[115vh] flex-col justify-between px-6 pb-16 pt-24 sm:px-8"
      >
        {/* CAD Spec Corner Blocks + Dimension Callouts matching Blueprint Aesthetic */}
        <div
          className={cn(
            "mx-auto flex w-full max-w-[1180px] items-start justify-between transition-opacity duration-500",
            activeStage === 1 ? "opacity-100" : "opacity-0",
          )}
        >
          <div className="rounded-sm border border-[#3A352B] bg-[#0C0C0D]/80 px-2.5 py-1.5 font-mono tnum text-[10px] leading-relaxed text-[#B9AA8B]">
            <div>Scale &nbsp;&nbsp;&nbsp;&nbsp; 1:34</div>
            <div>Vertices &nbsp; 85,633</div>
            <div>Triangles 137,264</div>
            <div>Chassis &nbsp;&nbsp; C-01 Hatchback</div>
          </div>

          <div className="hidden flex-wrap justify-end gap-2 sm:flex">
            {[
              { code: "H-05", label: "4-Seater Cabin" },
              { code: "S-04", label: "Compact Suspension" },
              { code: "W-10", label: "15-inch Wheels" },
              { code: "B-18", label: "Underfloor Pack" },
              { code: "3750mm", label: "2450mm WB · 71.5°" },
            ].map((tag) => (
              <span
                key={tag.code}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#3A352B] bg-[#0C0C0D]/85 px-2 py-1 font-mono tnum text-[10px] text-[#D8C9A9]"
              >
                <span className="h-1.5 w-1.5 rounded-[1px] bg-[#E5987E]" />
                <span className="text-[#E5987E]">{tag.code}</span>
                <span className="text-[#9E9584]">{tag.label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Bottom Editorial Band (enscribe.dev-style technical breakdown) */}
        <div className="mx-auto mt-auto w-full max-w-[1180px] pt-[46vh]">
          <div className="pointer-events-auto grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Lead Thesis Card */}
            <div className="rounded-md border border-line bg-[#111114]/95 p-6 lg:col-span-5">
              <div className="flex items-center gap-2 font-mono tnum text-[11px] uppercase tracking-[0.08em] text-[#E6A259]">
                <Gauge size={13} />
                <span>01 / Stopping-Distance Physics</span>
              </div>
              <h2 className="font-display mt-2.5 text-2xl leading-tight tracking-tight text-ink sm:text-3xl">
                Never overdrive what you can actually see.
              </h2>
              <p className="mt-2.5 text-xs leading-relaxed text-ink-2 sm:text-sm">
                Drishti derives safe cruising speed from the physical stopping envelope—combining driver reaction delay,
                surface friction, vehicle braking capacity, and practical obstacle-recognition sight distance.
              </p>

              <div className="mt-4 space-y-2 rounded-sm border border-line bg-[#0C0C0D] p-3 font-mono tnum text-[11px]">
                <div className="flex items-center justify-between text-ink">
                  <span className="text-ink-2">Total stop distance</span>
                  <span>d_stop = v·t_r + v² / (2·μ·g)</span>
                </div>
                <div className="flex items-center justify-between text-ink">
                  <span className="text-ink-2">Cruising safe speed</span>
                  <span>v_safe(μ_c = 0.75μ, D_sight)</span>
                </div>
                <div className="flex items-center justify-between text-[#E6A259]">
                  <span className="text-ink-2">Practical sight range</span>
                  <span>D_sight = 0.35·MOR − 10 m</span>
                </div>
              </div>
            </div>

            {/* Friction & Vehicle Multipliers + Composite Danger */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
              <div className="rounded-md border border-line bg-[#111114]/95 p-5">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[#D8C9A9]">
                  <Layers size={13} className="text-[#E6A259]" />
                  <span>Road Friction (μ) &amp; Fleet Class</span>
                </div>
                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between border-b border-line/60 pb-1.5">
                    <span className="text-ink-2">Dry asphalt</span>
                    <span className="font-mono tnum text-ink">μ = 0.70</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-line/60 pb-1.5">
                    <span className="text-ink-2">Wet / misty / fog (&lt; 1 km)</span>
                    <span className="font-mono tnum text-warn">μ = 0.45</span>
                  </div>
                  <div className="flex items-center justify-between border-b border-line/60 pb-1.5">
                    <span className="text-ink-2">Unpaved / degraded</span>
                    <span className="font-mono tnum text-danger">μ = 0.30</span>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-1.5 font-mono tnum text-[10px] text-ink-2">
                  <div className="rounded border border-line bg-[#0C0C0D] px-2 py-1">Hatchback · 1.00× μ</div>
                  <div className="rounded border border-line bg-[#0C0C0D] px-2 py-1">SUV · 0.94× μ</div>
                  <div className="rounded border border-line bg-[#0C0C0D] px-2 py-1">2-Wheeler · 0.82× μ</div>
                  <div className="rounded border border-line bg-[#0C0C0D] px-2 py-1">Heavy Truck · 0.68× μ</div>
                </div>
              </div>

              <div className="rounded-md border border-line bg-[#111114]/95 p-5">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[#D8C9A9]">
                  <ShieldAlert size={13} className="text-danger" />
                  <span>Corridor Risk Weights</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-2">
                  Every 5 km waypoint scores environmental visibility alongside OSM carriageway geometry and MoRTH
                  accident history, dynamically scaling safe speed limits.
                </p>
                <div className="mt-3 space-y-2 text-[11px]">
                  {[
                    { label: "Visibility & PM2.5 haze", pct: 40, color: "#E6A259" },
                    { label: "Lane width & median divider", pct: 25, color: "#D8C9A9" },
                    { label: "Surface & smoothness", pct: 20, color: "#9E9EA6" },
                    { label: "MoRTH blackspot proximity", pct: 15, color: "#E5484D" },
                  ].map((row) => (
                    <div key={row.label}>
                      <div className="flex justify-between text-ink-2">
                        <span>{row.label}</span>
                        <span className="font-mono tnum text-ink">{row.pct}%</span>
                      </div>
                      <div className="mt-1 h-1 w-full rounded-full bg-surface-3">
                        <div className="h-full rounded-full" style={{ width: `${row.pct * 2.2}%`, background: row.color }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- SECTION 2: ATMOSPHERIC FOG FLOW, HEADLIGHTS & SENSOR FUSION ---------------- */}
      <section
        ref={section2Ref}
        className="relative flex min-h-[120vh] flex-col justify-between px-6 pb-20 pt-24 sm:px-8"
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

          <div className="rounded-sm border border-[#3A352B] bg-[#0C0C0D]/85 px-2.5 py-1.5 font-mono tnum text-[10px] leading-relaxed text-[#B9AA8B]">
            <div>Scale 1:250 · Span 320 m</div>
            <div>RH 98.4% · Boundary 62–85 m</div>
            <div className="text-[#E5987E]">VISIBILITY &lt; 30 m · PM 10–15 µm</div>
          </div>
        </div>

        {/* Bottom Editorial Grid: Headlight Scattering + Koschmieder Smog + Live Data Sources + H3 Caching */}
        <div className="mx-auto mt-auto w-full max-w-[1180px] pt-[46vh]">
          <div className="pointer-events-auto grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Interactive Headlights vs Smog Card */}
            <div className="rounded-md border border-line bg-[#111114]/95 p-5 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[#E6A259]">
                  <SunMedium size={13} />
                  <span>02 / Headlight Scattering in Fog</span>
                </div>
                <span className="font-mono text-[10px] text-ink-2">Interactive beam</span>
              </div>
              <h3 className="font-display mt-2 text-xl leading-snug text-ink">
                How beam spectrum &amp; pitch alter smog visibility.
              </h3>

              {/* Interactive 3-way Headlight Controls driving the 3D Car facing the 3D Fog */}
              <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-sm border border-line bg-[#0C0C0D] p-1">
                {HEADLIGHT_DEMOS.map((opt) => {
                  const active = headlightMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSelectHeadlight(opt.id)}
                      aria-pressed={active}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-sm border px-2 py-1.5 text-[11px] font-medium transition-colors",
                        active ? opt.activeCls : "border-transparent text-ink-2 hover:bg-surface-3 hover:text-ink",
                      )}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          background: opt.swatch,
                          boxShadow: active ? `0 0 6px ${opt.swatch}` : "none",
                        }}
                      />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 rounded-sm border border-line bg-[#0C0C0D] p-3 text-xs leading-relaxed text-ink-2">
                <div className="mb-1 flex items-center justify-between font-mono tnum text-[11px]">
                  <span style={{ color: activeBeam.swatch }}>{activeBeam.label} ({activeBeam.kelvin})</span>
                  <span className="text-ink-3">0.82·HG(θ,g) + 0.18·HG(−θ,0.55)</span>
                </div>
                <p>{activeBeam.summary}</p>
              </div>
            </div>

            {/* Koschmieder Smog Physics + Live Sensor Extraction & H3 Caching */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
              <div className="rounded-md border border-line bg-[#111114]/95 p-5">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[#D8C9A9]">
                  <Eye size={13} className="text-[#E6A259]" />
                  <span>Koschmieder &amp; PM2.5 Hygroscopicity</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-2">
                  Atmospheric extinction follows Koschmieder&apos;s Law (<code className="font-mono text-ink">β = ln(50)/MOR</code>)
                  and partitions live CAMS particulates from radiation droplet fog:
                </p>
                <div className="mt-3 space-y-1.5 rounded-sm border border-line bg-[#0C0C0D] p-2.5 font-mono tnum text-[10px] text-ink-2">
                  <div className="flex justify-between">
                    <span>Aerosol extinction</span>
                    <span className="text-ink">β = 8.5e−6 · PM2.5 · f(RH)</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Hygroscopic growth</span>
                    <span className="text-[#E6A259]">f(RH) = (1 − a_w)⁻⁰·⁴⁵</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Species asymmetry</span>
                    <span className="text-ink">g = 0.55 (smog) → 0.62 (fog)</span>
                  </div>
                </div>
                <p className="mt-2.5 text-[11px] leading-relaxed text-ink-2">
                  Aerosol scatters short blue light more strongly (warm brown haze), while water droplets hug the
                  ground layer and turn high-beam scatter white.
                </p>
              </div>

              <div className="rounded-md border border-line bg-[#111114]/95 p-5">
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[#D8C9A9]">
                  <Database size={13} className="text-safe" />
                  <span>Live Data Fusion &amp; Uber H3 Cache</span>
                </div>
                <ul className="mt-2.5 space-y-2 text-[11px] leading-snug text-ink-2">
                  <li className="flex items-start gap-2">
                    <Radio size={12} className="mt-0.5 shrink-0 text-[#E6A259]" />
                    <span>
                      <strong className="text-ink">Open-Meteo + CAMS:</strong> 25-hour visibility, RH, rain, temp, PM2.5 &amp; PM10.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Cpu size={12} className="mt-0.5 shrink-0 text-safe" />
                    <span>
                      <strong className="text-ink">CPCB/DPCC &amp; METAR:</strong> WAQI ground AQI (≤ 20 km IDW) &amp; runway RVR
                      (<code className="font-mono">VIDP, VIAG, VICG</code>).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Layers size={12} className="mt-0.5 shrink-0 text-[#93C5FD]" />
                    <span>
                      <strong className="text-ink">Uber H3 &amp; OSM Overpass:</strong> Hex-indexed <code className="font-mono">atmo:h3</code>{" "}
                      cache + 120 m road geometry &amp; MoRTH blackspots.
                    </span>
                  </li>
                </ul>

                <button
                  type="button"
                  onClick={onScrollTop}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-sm border border-line bg-surface-2 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-3"
                >
                  <ArrowUp size={13} />
                  Back to route search
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

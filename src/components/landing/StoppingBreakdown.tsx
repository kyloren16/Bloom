import { Ruler, Layers, ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { VehicleClass } from "@/types";
import { cn } from "@/utils/cn";
import {
  CRUISE_BRAKE_UTILIZATION, G, MU_DRY, MU_POOR, MU_WET, REACTION_TIME,
  VEHICLE_SPECS, SIGHT_CLEARANCE_M, SIGHT_CONTRAST_RATIO, stoppingDistanceM, VEHICLE_CLASS_LIST,
} from "@/utils/physics";

const SURFACES = [
  { name: "Dry asphalt", mu: MU_DRY },
  { name: "Wet, mist or fog (< 1 km)", mu: MU_WET },
  { name: "Unpaved or degraded", mu: MU_POOR },
];

const WEIGHTS = [
  { label: "Visibility & PM₂.₅ haze", pct: 45, color: "#E6A259" },
  { label: "Lane width & median", pct: 22, color: "#D8C9A9" },
  { label: "Surface quality", pct: 18, color: "#9E9EA6" },
  { label: "MoRTH blackspots", pct: 15, color: "#E5484D" },
];

function StoppingDistance({ mu }: { mu: number }) {
  const [speed, setSpeed] = useState(60);
  const minSpeed = 20;
  const maxSpeed = 120;
  const speedPercent = 100 * (speed - minSpeed) / (maxSpeed - minSpeed);
  const distance = stoppingDistanceM(speed, mu);
  const reaction = speed / 3.6 * REACTION_TIME;
  const braking = distance - reaction;

  return (
    <div className="max-lg:order-1 max-lg:border-t">
      <h3><Ruler size={15} className="text-[#E6A259]" /> Stopping distance</h3>
      <div className="mt-4 flex items-end justify-between gap-2">
        <output aria-label="Estimated stopping distance" className="font-mono text-4xl tracking-tight text-ink">
          {distance.toFixed(1)}<span className="ml-1 text-xl text-ink-2">m</span>
        </output>
        <span className="pb-1 text-xs text-ink-2">{REACTION_TIME} s reaction time</span>
      </div>
      <div aria-hidden="true" className="mt-4 flex h-4 gap-0.5">
        <div className="bg-[#D8C9A9]" style={{ flex: reaction }} />
        <div className="bg-[#E6A259] bg-[repeating-linear-gradient(-45deg,transparent_0_3px,#11111455_3px_5px)]" style={{ flex: braking }} />
      </div>
      <div aria-hidden="true" className="mt-1 h-1.5 bg-[repeating-linear-gradient(90deg,#756B5A_0_1px,transparent_1px_2.5%)]" />
      <div className="mt-2 flex justify-between gap-2 text-xs text-ink-2">
        <span>Reaction <span className="font-mono text-[#D8C9A9]">{reaction.toFixed(1)} m</span></span>
        <span>Braking <span className="font-mono text-[#E6A259]">{braking.toFixed(1)} m</span></span>
      </div>
      <label className="mt-4 block border-t border-line pt-3 text-xs text-ink-2">
        <span className="flex items-center justify-between">
          Driving speed <span className="font-mono text-sm text-ink">{speed} km/h</span>
        </span>
        <input
          type="range"
          min={minSpeed}
          max={maxSpeed}
          step={5}
          value={speed}
          aria-label="Driving speed"
          aria-valuetext={`${speed} km/h`}
          onChange={(event) => setSpeed(event.currentTarget.valueAsNumber)}
          className="drishti-range block w-full"
          style={{
            height: 28,
            background: `linear-gradient(to right, #E6A259 ${speedPercent}%, var(--border-strong) ${speedPercent}%) center / 100% 4px no-repeat`,
          }}
        />
        <span className="flex justify-between font-mono text-[11px]"><span>{minSpeed}</span><span>{maxSpeed} km/h</span></span>
      </label>
    </div>
  );
}

function RiskWeights() {
  return (
    <div className="max-sm:order-2 sm:max-lg:!border-t-0">
      <h3><ShieldAlert size={15} className="text-danger" /> Corridor risk weights</h3>
      <div className="mt-4 flex items-center gap-4">
        <svg viewBox="0 0 100 100" className="w-[30%] max-w-28 shrink-0" aria-hidden="true">
          {WEIGHTS.map(({ label, pct, color }, index) => (
            <circle
              key={label}
              cx="50" cy="50" r="43" pathLength="100"
              fill="none" stroke={color} strokeWidth="11"
              strokeDasharray={`${pct - 1} ${101 - pct}`}
              strokeDashoffset={-WEIGHTS.slice(0, index).reduce((sum, item) => sum + item.pct, 0)}
              transform="rotate(-90 50 50)"
            />
          ))}
          <text x="50" y="49" textAnchor="middle" className="fill-ink font-mono text-[16px]">100%</text>
          <text x="50" y="64" textAnchor="middle" className="fill-ink-2 font-mono text-[10px]">TOTAL</text>
        </svg>
        <ul className="flex-1 space-y-2.5 text-xs text-ink-2">
          {WEIGHTS.map(({ label, color, pct }) => (
            <li key={label} className="flex items-center gap-2">
              <span className="size-1.5 shrink-0" style={{ backgroundColor: color }} />
              {label}
              <span className="ml-auto font-mono text-ink">{pct}%</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-ink-2">
        Bloom scores the route every 5 km. A severe hazard can raise the score above the weighted average.
      </p>
      <div className="mt-4 grid grid-cols-4 gap-1 text-center text-[11px] text-ink-2" aria-label="Danger score bands">
        {[
          ["Low", "0–24", "#34A853"], ["Moderate", "25–49", "#F5A623"],
          ["Severe", "50–74", "#E5484D"], ["Critical", "75–100", "#F28B82"],
        ].map(([label, range, color]) => (
          <div key={label} className="border-t-2 pt-1.5" style={{ borderColor: color }}>
            <div className="font-mono text-ink">{range}</div>
            {label}
          </div>
        ))}
      </div>
    </div>
  );
}

export function StoppingBreakdown({ vehicleClass, onSelectVehicle }: {
  vehicleClass: VehicleClass;
  onSelectVehicle: (vehicle: VehicleClass) => void;
}) {
  const [surface, setSurface] = useState(SURFACES[1]);
  const vehicle = VEHICLE_SPECS[vehicleClass];

  return (
    <>
      <StoppingDistance mu={surface.mu * vehicle.brakeFactor} />
      <div className="max-lg:!border-t-0">
        <h3><Layers size={15} className="text-[#E6A259]" /> Road friction &amp; vehicle</h3>
        <div className="mt-3 divide-y divide-line/70" role="group" aria-label="Road surface">
          {SURFACES.map((item) => (
            <button
              type="button"
              key={item.name}
              aria-pressed={surface === item}
              onClick={() => setSurface(item)}
              className="flex w-full items-center gap-2.5 py-2.5 text-left text-xs text-ink-2 hover:text-ink aria-pressed:text-[#E6A259]"
            >
              <span className={cn("size-2.5 shrink-0 rounded-full border border-current", surface === item && "bg-current ring-2 ring-inset ring-[#111114]")} />
              {item.name}
              <span className="ml-auto whitespace-nowrap font-mono">μ {item.mu.toFixed(2)}</span>
            </button>
          ))}
        </div>
        <div className="@container mt-3 grid grid-cols-2 gap-1.5" role="group" aria-label="Vehicle braking factor">
          {VEHICLE_CLASS_LIST.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={vehicle === item}
              onClick={() => onSelectVehicle(item.id)}
              className="flex flex-wrap items-center justify-between gap-1 rounded-sm border border-line px-2 py-2.5 text-xs text-ink-2 @max-[270px]:px-1 @max-[270px]:text-[11px] hover:border-line-strong aria-pressed:border-[#E6A259]/70 aria-pressed:bg-[#332B18] aria-pressed:text-[#FFF3C4]"
            >
              {item.id === "heavy_truck" ? item.label : item.shortLabel}
              <span className="font-mono text-[11px]">{item.brakeFactor.toFixed(2)}×</span>
            </button>
          ))}
        </div>
      </div>
      <RiskWeights />
    </>
  );
}

export function StoppingEquations() {
  return (
    <>
      <div>
        <dt>Stopping distance</dt>
        <dd>d<sub>stop</sub> = v·t<sub>r</sub> + v² / (2μg)</dd>
        <dd>t<sub>r</sub> = {REACTION_TIME} s · g = {G} m/s²</dd>
        <dd>μ = road friction × vehicle factor</dd>
      </div>
      <div>
        <dt>Practical sight range</dt>
        <dd>D<sub>sight</sub> = max(8 m, {SIGHT_CONTRAST_RATIO}·MOR − {SIGHT_CLEARANCE_M} m)</dd>
        <dd>MOR = meteorological optical range</dd>
        <dd className="!font-sans !text-ink-2">Bloom limits cruising speed so the driver has room to react and brake within this range.</dd>
      </div>
      <div>
        <dt>Cruising speed limit from sight range</dt>
        <dd>v<sub>safe</sub> = 3.6·[√(a² + 2μ<sub>c</sub>gD<sub>sight</sub>) − a]</dd>
        <dd>a = μ<sub>c</sub>gt<sub>r</sub> · μ<sub>c</sub> = {CRUISE_BRAKE_UTILIZATION}·μ</dd>
        <dd>v in m/s · v<sub>safe</sub> in km/h</dd>
      </div>
    </>
  );
}

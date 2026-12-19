import { ArrowUp, Cpu, Database, Eye, Flashlight, Layers, Radio } from "lucide-react";
import { useId } from "react";
import { BEAM_OPTICS } from "@/components/three/beamOptics";
import type { HeadlightMode } from "@/types";
import { modelAtmosphere } from "@/utils/atmosphere";
import { cn } from "@/utils/cn";

type Beam = Exclude<HeadlightMode, "off">;

const BEAMS = {
  low: {
    label: "Low Beam",
    kelvin: 4300,
    color: "#FFE082",
    active: "border-[#FFE082]/70 bg-[#332B18] text-[#FFF3C4]",
    summary: "A sharp cutoff below eye level lights the lane markings and limits how much light reaches the fog above.",
  },
  high: {
    label: "High Beam",
    kelvin: 6000,
    color: "#93C5FD",
    active: "border-[#93C5FD]/70 bg-[#18293D] text-[#DBEAFE]",
    summary: "The cool beam points up into dense fog. Droplets scatter light back toward the driver, creating white glare.",
  },
  fog: {
    label: "Yellow Fog",
    kelvin: 3000,
    color: "#FBBF24",
    active: "border-[#FBBF24]/80 bg-[#38270D] text-[#FDE68A]",
    summary: "Mounted at 0.38 m, the amber beam aims below the D-03 dew point boundary and reduces short-wavelength scatter.",
  },
};

function BeamProfile({ mode }: { mode: Beam }) {
  const gradientId = useId();
  const { color } = BEAMS[mode];
  const lampY = mode === "fog" ? 58 : 51;
  const pitch = BEAM_OPTICS[mode].pitch;
  const endX = mode === "fog" ? 215 : 400;
  const endY = lampY - (endX - 105) * Math.tan(pitch * Math.PI / 180);

  return (
    <svg viewBox="0 0 400 85" aria-hidden="true" className="cad-grid-bg w-full bg-[#0C0C0D]">
      <defs>
        <linearGradient id={gradientId}>
          <stop stopColor={color} stopOpacity="0.95" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 68H400 M0 74H400" stroke="#5B5244" />
      <path d="M0 71H400" stroke="#B9AA8B" strokeDasharray="15 11" strokeOpacity=".6" />
      <g stroke="#D8C9A9" strokeWidth=".9" fill="none" strokeLinejoin="round">
        <path d="M17 59L10 57 9 46 15 42 21 28 17 26Q34 22 54 26L77 40 96 44 104 50 105 58 95 60
          M37 60H75 M17 59a10 10 0 0 1 20 1 M75 60a10 10 0 0 1 20 0" />
        <path d="M17 42L24 29Q41 26 52 29L72 41Z M40 28V42 M44 28V42 M10 46L101 48
          M43 42L45 57H69L70 41 M49 50H54 M35 50H40 M15 42L24 46 M96 48L100 52H104" opacity=".7" />
        {[27, 85].map((x) => (
          <g key={x}>
            <circle cx={x} cy="60" r="8" />
            <circle cx={x} cy="60" r="5" />
            <path d={`M${x - 5} 60h10 M${x} 55v10`} opacity=".7" />
          </g>
        ))}
      </g>
      <path d={`M105 ${lampY} H400`} stroke="#B9AA8B" strokeOpacity=".5" strokeDasharray="4 5" />
      <path d={`M103 ${lampY - 2} L${endX} ${mode === "high" ? 4 : lampY} V68 H${mode === "high" ? 290 : 158} L103 ${lampY + 2}Z`} fill={`url(#${gradientId})`} />
      <path d={`M104 ${lampY} L${endX} ${Math.min(68, endY)}`} stroke={color} />
      <circle cx="104" cy={lampY} r="2.5" fill={color} />
      {Array.from({ length: 85 }, (_, i) => (
        <circle key={i} cx={117 + (i * 73) % 280} cy={6 + (i * i * 7) % 61} r={i % 3 ? 0.65 : 1} fill={color} opacity=".45" />
      ))}
    </svg>
  );
}

const growthCurve = Array.from({ length: 101 }, (_, humidityPct) => {
  const { hygroscopicGrowth } = modelAtmosphere({ visibilityM: 1000, pm2_5: 50, humidityPct });
  return `${humidityPct * 3},${(50 - (hygroscopicGrowth - 1) * 13).toFixed(2)}`;
}).join(" ");

function LightScattering() {
  return (
    <div>
      <h3><Eye size={15} className="text-[#E6A259]" /> Smog vs. fog</h3>
      <dl className="mt-3 space-y-3 text-xs leading-relaxed text-ink-2">
        <div>
          <dt className="flex justify-between font-medium text-ink">Smog particles <span className="font-mono text-[#E6A259]">g = 0.55</span></dt>
          <dd>Fine particles scatter more blue light, giving winter smog a brown tint.</dd>
        </div>
        <div>
          <dt className="flex justify-between font-medium text-ink">Fog droplets <span className="font-mono text-[#93C5FD]">g = 0.62</span></dt>
          <dd>Most light scatters forward. Light scattered back toward the driver causes glare.</dd>
        </div>
      </dl>
      <figure className="mt-4 border-t border-line pt-3 text-[11px] text-ink-2">
        <figcaption className="flex justify-between gap-1">
          PM₂.₅ growth with humidity <span className="font-mono text-[#E6A259]">1–4.5×</span>
        </figcaption>
        <svg aria-hidden="true" viewBox="0 0 300 54" preserveAspectRatio="none" className="mt-1 h-12 w-full">
          <path d="M0 5H300 M0 27H300 M0 50H300 M75 5V50 M150 5V50 M225 5V50" stroke="#3A352B" strokeDasharray="3 3" />
          <polygon points={`0,50 ${growthCurve} 300,50`} fill="#E6A259" opacity=".10" />
          <polyline points={growthCurve} fill="none" stroke="#E6A259" strokeWidth="1.6" />
        </svg>
        <div className="flex justify-between font-mono"><span>0% RH</span><span>50%</span><span>100%</span></div>
      </figure>
    </div>
  );
}

function DataSources({ onScrollTop }: { onScrollTop: () => void }) {
  return (
    <div className="flex flex-col">
      <h3><Database size={15} className="text-safe" /> Live data sources</h3>
      <ul className="my-3 flex-1 space-y-3 text-xs leading-relaxed text-ink-2 [&_li]:flex [&_li]:gap-2.5 [&_strong]:block [&_strong]:font-medium [&_strong]:text-ink [&_svg]:mt-0.5 [&_svg]:shrink-0">
        <li>
          <Radio size={14} className="text-[#E6A259]" />
          <span><strong>Open-Meteo + CAMS</strong>24-hour forecast for visibility, humidity, rain, temperature, PM₂.₅ and PM₁₀.</span>
        </li>
        <li>
          <Cpu size={14} className="text-safe" />
          <span>
            <strong>CPCB / State PCB + METAR</strong>
            WAQI ground readings (≤ 20 km, IDW, PM₂.₅ equivalent) and visibility from 12 airports including VIDP, VICG and VABB.
          </span>
        </li>
        <li>
          <Layers size={14} className="text-[#93C5FD]" />
          <span>
            <strong>Uber H3 + OSM Overpass</strong>
            Hexagonal <code className="font-mono text-[11px]">bloom:atmo:h3</code> cache, road geometry within 120 m and MoRTH blackspots.
          </span>
        </li>
      </ul>
      <button
        type="button"
        onClick={onScrollTop}
        className="flex w-full items-center justify-center gap-1.5 rounded-sm border border-line bg-surface-2 py-2 text-xs font-medium text-ink hover:bg-surface-3"
      >
        <ArrowUp size={13} /> Back to route search
      </button>
    </div>
  );
}

export function BeamBreakdown({ headlightMode, onSelectHeadlight, onScrollTop }: {
  headlightMode: Beam;
  onSelectHeadlight: (mode: Beam) => void;
  onScrollTop: () => void;
}) {
  const beam = BEAMS[headlightMode];
  const { pitch } = BEAM_OPTICS[headlightMode];

  return (
    <>
      <div>
        <h3><Flashlight size={15} className="text-[#E6A259]" /> Beam profile</h3>
        <div role="group" aria-label="Headlight mode" className="my-3 grid grid-cols-3 gap-1">
          {(Object.keys(BEAMS) as Beam[]).map((mode) => (
            <button
              type="button"
              key={mode}
              onClick={() => onSelectHeadlight(mode)}
              aria-pressed={mode === headlightMode}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-sm border px-1 py-2.5 text-xs font-medium transition-colors",
                mode === headlightMode ? BEAMS[mode].active : "border-line text-ink-2 hover:bg-surface-3 hover:text-ink",
              )}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ background: BEAMS[mode].color }} />
              {BEAMS[mode].label}
            </button>
          ))}
        </div>
        <BeamProfile mode={headlightMode} />
        <div aria-live="polite" className="mt-3 text-xs leading-relaxed text-ink-2">
          <div className="mb-2.5 flex flex-wrap gap-x-9 gap-y-1">
            <span>Color temperature <span className="block font-mono text-lg" style={{ color: beam.color }}>{beam.kelvin} K</span></span>
            <span>Pitch <span className="block font-mono text-lg" style={{ color: beam.color }}>{pitch > 0 && "+"}{pitch}°</span></span>
          </div>
          <p className="text-[13px]">{beam.summary}</p>
        </div>
      </div>
      <LightScattering />
      <DataSources onScrollTop={onScrollTop} />
    </>
  );
}

export function ScatteringEquations() {
  return (
    <>
      <div>
        <dt>Light scattering · Henyey–Greenstein</dt>
        <dd>Φ(θ) = 0.82·HG(θ, g) + 0.18·HG(−θ, 0.55)</dd>
        <dd>g = Mie asymmetry · 18% back lobe</dd>
      </div>
      <div>
        <dt>Koschmieder’s law &amp; hygroscopic growth</dt>
        <dd>β<sub>total</sub> = ln(20) / MOR</dd>
        <dd>f(RH) = min(4.5, (1 − a<sub>w</sub>)<sup>−0.45</sup>)</dd>
        <dd>a<sub>w</sub> = min(RH / 100, 0.97)</dd>
      </div>
      <div>
        <dt>Aerosol extinction</dt>
        <dd>β<sub>PM</sub> = 8.5×10<sup>−6</sup>·PM₂.₅·f(RH)<br />+ 1.6×10<sup>−6</sup>·max(0, PM₁₀ − PM₂.₅)</dd>
      </div>
    </>
  );
}

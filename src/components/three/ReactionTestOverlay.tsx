import { AlertOctagon, CheckCircle2, Hand, Play, RotateCcw, ShieldCheck, Timer, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { sceneState } from "@/components/three/sceneState";
import { useActiveTelemetry } from "@/hooks/useActiveTelemetry";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { audioEngine } from "@/utils/audioEngine";
import { cn } from "@/utils/cn";
import { clamp } from "@/utils/geo";
import { G, impactSpeedKmh, stoppingDistanceM, VEHICLE_SPECS } from "@/utils/physics";

const SPEED_PRESETS = [60, 80, 100, 120];
const CAR_STOP_CLEARANCE = 5.4; // bumper-to-bumper contact clearance (m)

/**
 * Interactive "Can You Stop in Time?" Reaction-Time Mini-Sim.
 * Measures exact Spacebar / click reaction latency (ms), applies live friction & vehicle-class
 * stopping equation d = v·t_r + v²/(2μg), animates 3D deceleration & nose-dive, and displays
 * safe margin or impact velocity with a 1-click "Retry at Safe Speed" button.
 */
export function ReactionTestOverlay() {
  const t = useActiveTelemetry(15);
  const {
    reaction,
    vehicleClass,
    hazardMode,
    activeTab,
    setReactionSpeed,
    setReactionPhase,
    finishReactionTest,
    closeReactionTest,
  } = useDrishtiStore(
    useShallow((s) => ({
      reaction: s.reactionTestState,
      vehicleClass: s.vehicleClass,
      hazardMode: s.hazardMode,
      activeTab: s.activeTab,
      setReactionSpeed: s.setReactionSpeed,
      setReactionPhase: s.setReactionPhase,
      finishReactionTest: s.finishReactionTest,
      closeReactionTest: s.closeReactionTest,
    })),
  );

  const [liveSpeed, setLiveSpeed] = useState(reaction.testSpeedKmh);
  const [liveGap, setLiveGap] = useState(90);
  const [falseStartMsg, setFalseStartMsg] = useState(false);

  const delayTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number>(0);
  const simRef = useRef({
    speedMs: 0,
    initialSpeedKmh: 80,
    gapM: 90,
    startDistM: 90,
    mu: 0.45,
    safeSpeedKmh: 60,
    cueMs: 0,
    reactionSec: 0,
    braking: false,
    lastFrameMs: 0,
  });

  const clearTimers = useCallback(() => {
    if (delayTimerRef.current !== null) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  const resetSceneOverride = useCallback(() => {
    sceneState.reaction.active = false;
    sceneState.reaction.hardBrakeFlash = false;
    sceneState.reaction.noseDive = 0;
    sceneState.reaction.impactShake = 0;
  }, []);

  // Clear timers & scene override only when closing the test or leaving the cockpit tab
  useEffect(() => {
    if (activeTab !== "cockpit" || reaction.phase === "idle") {
      clearTimers();
      resetSceneOverride();
      setFalseStartMsg(false);
    }
  }, [activeTab, reaction.phase, clearTimers, resetSceneOverride]);

  // Cleanup only on actual unmount
  useEffect(
    () => () => {
      clearTimers();
      resetSceneOverride();
    },
    [clearTimers, resetSceneOverride],
  );

  const startRun = useCallback(
    (overrideSpeed?: number) => {
      if (!t) return;
      clearTimers();
      setFalseStartMsg(false);

      const speedKmh = Math.round(overrideSpeed ?? useDrishtiStore.getState().reactionTestState.testSpeedKmh);
      if (overrideSpeed !== undefined) setReactionSpeed(speedKmh);

      const mu = t.mu;
      // Available stopping sight distance reflects the real live visibility!
      // When air is very clear (> 180 m), cap at realistic highway following gap (~95–135 m) so brake test stays engaging,
      // and in unlit parked truck mode use live visibility directly (clamped 32..140 m).
      const rawAvail =
        hazardMode === "parked_truck"
          ? clamp(t.visibility, 32, 130)
          : Math.min(clamp(t.visibility, 32, 220), Math.max(t.safeHeadway * 1.15, 48));
      const startDistM = Math.round(rawAvail);

      const cruiseDist = hazardMode === "parked_truck" ? Math.max(startDistM + 65, 160) : Math.max(startDistM, 52);

      sceneState.reaction.active = true;
      sceneState.reaction.speedKmh = speedKmh;
      sceneState.reaction.leadDistance = cruiseDist;
      sceneState.reaction.hardBrakeFlash = false;
      sceneState.reaction.noseDive = 0;
      sceneState.reaction.impactShake = 0;

      simRef.current = {
        speedMs: speedKmh / 3.6,
        initialSpeedKmh: speedKmh,
        gapM: startDistM,
        startDistM,
        mu,
        safeSpeedKmh: t.safeSpeed,
        cueMs: 0,
        reactionSec: 0,
        braking: false,
        lastFrameMs: performance.now(),
      };

      setLiveSpeed(speedKmh);
      setLiveGap(startDistM);
      setReactionPhase({
        phase: "waiting",
        testSpeedKmh: speedKmh,
        cueTimestamp: null,
        reactionMs: null,
        startDistM,
        result: null,
      });

      const delayMs = 2000 + Math.random() * 3000; // randomized 2–5s
      delayTimerRef.current = window.setTimeout(() => {
        const cueMs = performance.now();
        simRef.current.cueMs = cueMs;
        simRef.current.lastFrameMs = cueMs;
        simRef.current.gapM = startDistM;

        sceneState.reaction.leadDistance = startDistM + CAR_STOP_CLEARANCE;
        sceneState.reaction.hardBrakeFlash = true;
        audioEngine.playWarningChime(true);

        setReactionPhase({ phase: "brake_now", cueTimestamp: cueMs });

        // Animate vehicle closing in during driver reaction window
        const tickCue = (now: number) => {
          const dt = Math.min(0.05, (now - simRef.current.lastFrameMs) / 1000);
          simRef.current.lastFrameMs = now;
          if (simRef.current.braking) return;

          simRef.current.gapM -= simRef.current.speedMs * dt;
          sceneState.reaction.leadDistance = Math.max(CAR_STOP_CLEARANCE, simRef.current.gapM + CAR_STOP_CLEARANCE);
          setLiveGap(Math.max(0, simRef.current.gapM));

          if (simRef.current.gapM <= 0) {
            const elapsedMs = Math.round(now - simRef.current.cueMs);
            sceneState.reaction.speedKmh = 0;
            sceneState.reaction.impactShake = 1;
            window.setTimeout(() => {
              sceneState.reaction.impactShake = 0;
            }, 420);
            const stopDist = stoppingDistanceM(simRef.current.initialSpeedKmh, simRef.current.mu, elapsedMs / 1000);
            finishReactionTest({
              stoppedSafely: false,
              timedOut: true,
              reactionMs: elapsedMs,
              speedKmh: simRef.current.initialSpeedKmh,
              mu: simRef.current.mu,
              availableDistM: simRef.current.startDistM,
              stoppingDistM: stopDist,
              marginM: simRef.current.startDistM - stopDist,
              impactSpeedKmh: simRef.current.initialSpeedKmh,
              safeSpeedKmh: simRef.current.safeSpeedKmh,
            });
            return;
          }
          rafRef.current = requestAnimationFrame(tickCue);
        };
        rafRef.current = requestAnimationFrame(tickCue);
      }, delayMs);
    },
    [t, hazardMode, clearTimers, setReactionPhase, setReactionSpeed, finishReactionTest],
  );

  const triggerBrake = useCallback(() => {
    const phase = useDrishtiStore.getState().reactionTestState.phase;
    if (phase === "waiting") {
      clearTimers();
      setFalseStartMsg(true);
      resetSceneOverride();
      setReactionPhase({ phase: "ready" });
      return;
    }
    if (phase !== "brake_now" || simRef.current.braking) return;

    const now = performance.now();
    const reactionMs = Math.max(90, Math.round(now - simRef.current.cueMs));
    const reactionSec = reactionMs / 1000;
    simRef.current.braking = true;
    simRef.current.reactionSec = reactionSec;
    simRef.current.lastFrameMs = now;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    // Exact physics stopping distance: d = v·t_r + v² / (2 μ g)
    const v0Kmh = simRef.current.initialSpeedKmh;
    const mu = simRef.current.mu;
    const avail = simRef.current.startDistM;
    const exactStop = stoppingDistanceM(v0Kmh, mu, reactionSec);
    const exactImpact = impactSpeedKmh(v0Kmh, mu, reactionSec, avail);
    const stoppedSafely = exactStop <= avail;

    // Sync gap to exact post-reaction remaining distance
    simRef.current.gapM = Math.max(0, avail - (v0Kmh / 3.6) * reactionSec);
    setReactionPhase({ phase: "braking", reactionMs });

    const decel = mu * G; // m/s²

    const tickBrake = (frameNow: number) => {
      const dt = Math.min(0.05, (frameNow - simRef.current.lastFrameMs) / 1000);
      simRef.current.lastFrameMs = frameNow;

      const prevV = simRef.current.speedMs;
      const nextV = Math.max(0, prevV - decel * dt);
      const stepDist = ((prevV + nextV) / 2) * dt;
      simRef.current.speedMs = nextV;
      simRef.current.gapM -= stepDist;

      sceneState.reaction.speedKmh = nextV * 3.6;
      sceneState.reaction.noseDive = clamp((nextV / Math.max(1, v0Kmh / 3.6)) * 0.048, 0, 0.048);
      sceneState.reaction.leadDistance = Math.max(CAR_STOP_CLEARANCE, simRef.current.gapM + CAR_STOP_CLEARANCE);

      setLiveSpeed(Math.round(nextV * 3.6));
      setLiveGap(Math.max(0, simRef.current.gapM));

      if (!stoppedSafely && simRef.current.gapM <= 0) {
        sceneState.reaction.speedKmh = 0;
        sceneState.reaction.noseDive = 0;
        sceneState.reaction.impactShake = 1;
        audioEngine.playWarningChime(true);
        window.setTimeout(() => {
          sceneState.reaction.impactShake = 0;
        }, 460);
        finishReactionTest({
          stoppedSafely: false,
          reactionMs,
          speedKmh: v0Kmh,
          mu,
          availableDistM: avail,
          stoppingDistM: exactStop,
          marginM: avail - exactStop,
          impactSpeedKmh: Math.max(1, Math.round(exactImpact)),
          safeSpeedKmh: simRef.current.safeSpeedKmh,
        });
        return;
      }

      if (nextV <= 0.05) {
        sceneState.reaction.speedKmh = 0;
        sceneState.reaction.noseDive = 0;
        if (stoppedSafely) audioEngine.playSafeChime();
        finishReactionTest({
          stoppedSafely,
          reactionMs,
          speedKmh: v0Kmh,
          mu,
          availableDistM: avail,
          stoppingDistM: exactStop,
          marginM: avail - exactStop,
          impactSpeedKmh: stoppedSafely ? 0 : Math.max(1, Math.round(exactImpact)),
          safeSpeedKmh: simRef.current.safeSpeedKmh,
        });
        return;
      }

      rafRef.current = requestAnimationFrame(tickBrake);
    };

    rafRef.current = requestAnimationFrame(tickBrake);
  }, [clearTimers, resetSceneOverride, setReactionPhase, finishReactionTest]);

  // Capture SPACEBAR while test is active (capture phase beats global play/pause shortcut)
  useEffect(() => {
    if (activeTab !== "cockpit" || reaction.phase === "idle") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        e.preventDefault();
        closeReactionTest();
        return;
      }
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (reaction.phase === "waiting" || reaction.phase === "brake_now") {
        triggerBrake();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [activeTab, reaction.phase, triggerBrake, closeReactionTest]);

  if (activeTab !== "cockpit" || reaction.phase === "idle" || !t) return null;

  const spec = VEHICLE_SPECS[vehicleClass];
  const safeRounded = Math.max(20, Math.round(t.safeSpeed));

  return (
    <div className="pointer-events-none absolute inset-x-0 top-20 bottom-20 z-30 flex items-center justify-center px-4">
      {/* READY / CONFIG */}
      {reaction.phase === "ready" && (
        <div className="pointer-events-auto w-full max-w-[400px] rounded-xl border border-line bg-surface p-5 shadow-none">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="overline">Reaction-time mini-sim</div>
              <h3 className="mt-1 text-base font-semibold text-ink">Can you stop in time?</h3>
            </div>
            <button
              type="button"
              onClick={closeReactionTest}
              className="rounded-lg p-1 text-ink-2 hover:bg-surface-3 hover:text-ink"
              aria-label="Close reaction test"
            >
              <X size={16} />
            </button>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-ink-2">
            After a random 2–5 second delay, the{" "}
            {hazardMode === "parked_truck"
              ? "unlit parked truck looms out of the fog"
              : "lead vehicle slams its brakes"}
            . Hit <kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink">Space</kbd>{" "}
            or click <strong>Brake</strong> as fast as you can.
          </p>

          {falseStartMsg && (
            <div className="mt-3 rounded-lg border border-warn/50 bg-[#2A2112] px-3 py-2 text-xs text-warn">
              Braked too early — wait for the hazard flash before hitting Space.
            </div>
          )}

          <div className="mt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-2">Cruise speed</span>
              <span className="font-mono tnum text-ink">{reaction.testSpeedKmh} km/h</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setReactionSpeed(safeRounded)}
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                  reaction.testSpeedKmh === safeRounded
                    ? "border-safe bg-[#12261A] text-safe"
                    : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
                )}
              >
                Safe ({safeRounded})
              </button>
              {SPEED_PRESETS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setReactionSpeed(sp)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 font-mono tnum text-xs font-medium transition-colors",
                    reaction.testSpeedKmh === sp
                      ? "border-accent bg-surface-3 text-accent"
                      : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
                  )}
                >
                  {sp}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-lg border border-line bg-surface-2 p-2.5 text-center text-[11px]">
            <div>
              <div className="text-ink-2">Vehicle</div>
              <div className="mt-0.5 font-medium text-ink">{spec.shortLabel}</div>
            </div>
            <div className="border-x border-line">
              <div className="text-ink-2">Friction μ</div>
              <div className="mt-0.5 font-mono tnum font-medium text-ink">{t.mu.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-ink-2">Visibility</div>
              <div className="mt-0.5 font-mono tnum font-medium text-ink">
                {t.visibility >= 1000 ? `${(t.visibility / 1000).toFixed(1)} km` : `${Math.round(t.visibility)} m`}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => startRun()}
            className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover"
          >
            <Play size={15} />
            Start test at {reaction.testSpeedKmh} km/h
          </button>
        </div>
      )}

      {/* WAITING (keep center windshield clear so user watches the road & fog!) */}
      {reaction.phase === "waiting" && (
        <div className="pointer-events-auto mt-auto mb-4 flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-none">
          <Timer size={16} className="text-ink-2" />
          <div className="text-xs">
            <div className="font-semibold text-ink">
              Cruising at <span className="font-mono tnum">{reaction.testSpeedKmh} km/h</span> — eyes on the road…
            </div>
            <div className="text-ink-2">Wait for brake lights / hazard, then hit Spacebar or Brake.</div>
          </div>
          <button
            type="button"
            onClick={triggerBrake}
            className="ml-2 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-3"
          >
            Brake
          </button>
          <button
            type="button"
            onClick={closeReactionTest}
            className="rounded-lg p-1 text-ink-2 hover:bg-surface-3 hover:text-ink"
            aria-label="Cancel test"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* BRAKE NOW */}
      {reaction.phase === "brake_now" && (
        <div className="pointer-events-auto mt-auto mb-4 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={triggerBrake}
            className="alert-pulse flex items-center gap-3 rounded-xl border border-danger bg-[#2B1416] px-8 py-4 text-base font-bold text-blackspot shadow-none active:scale-95"
          >
            <Hand size={20} />
            BRAKE NOW — PRESS SPACE
          </button>
          <div className="rounded-full border border-line bg-surface px-3 py-1 font-mono tnum text-xs text-ink">
            {liveSpeed} km/h · {liveGap.toFixed(0)} m gap
          </div>
        </div>
      )}

      {/* BRAKING DECELERATION */}
      {reaction.phase === "braking" && (
        <div className="pointer-events-auto mt-auto mb-4 flex items-center gap-4 rounded-xl border border-line bg-surface px-5 py-3 shadow-none">
          <div>
            <div className="text-[10px] text-ink-2">Reaction</div>
            <div className="font-mono tnum text-sm font-semibold text-accent">{reaction.reactionMs} ms</div>
          </div>
          <div className="h-7 w-px bg-line" />
          <div>
            <div className="text-[10px] text-ink-2">Braking</div>
            <div className="font-mono tnum text-sm font-semibold text-ink">{liveSpeed} km/h</div>
          </div>
          <div className="h-7 w-px bg-line" />
          <div>
            <div className="text-[10px] text-ink-2">Gap</div>
            <div className="font-mono tnum text-sm font-semibold text-warn">{liveGap.toFixed(1)} m</div>
          </div>
        </div>
      )}

      {/* RESULT CARD */}
      {reaction.phase === "result" && reaction.result && (
        <div
          className={cn(
            "pointer-events-auto w-full max-w-[420px] rounded-xl border bg-surface p-5 shadow-none",
            reaction.result.stoppedSafely ? "border-safe" : "border-danger",
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              {reaction.result.stoppedSafely ? (
                <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-safe" />
              ) : (
                <AlertOctagon size={22} className="mt-0.5 shrink-0 text-danger" />
              )}
              <div>
                <div className="overline">Reflex test result</div>
                <h3
                  className={cn(
                    "mt-1 text-base font-semibold leading-snug",
                    reaction.result.stoppedSafely ? "text-safe" : "text-blackspot",
                  )}
                >
                  {reaction.result.stoppedSafely ? (
                    <>Stopped safely with <span className="font-mono tnum">{Math.abs(reaction.result.marginM).toFixed(1)}m</span> to spare</>
                  ) : (
                    <>Impact at <span className="font-mono tnum">{Math.round(reaction.result.impactSpeedKmh)} km/h</span> — needed <span className="font-mono tnum">{Math.ceil(Math.abs(reaction.result.marginM))}m</span> more visibility</>
                  )}
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={closeReactionTest}
              className="rounded-lg p-1 text-ink-2 hover:bg-surface-3 hover:text-ink"
              aria-label="Close result"
            >
              <X size={16} />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <MetricBox
              label="Reaction time"
              value={reaction.result.timedOut ? "No brake" : `${reaction.result.reactionMs} ms`}
            />
            <MetricBox
              label="Stop distance"
              value={`${reaction.result.stoppingDistM.toFixed(1)} m`}
              accent={reaction.result.stoppedSafely ? "#34A853" : "#F28B82"}
            />
            <MetricBox label="Available gap" value={`${reaction.result.availableDistM.toFixed(0)} m`} />
          </div>

          <div className="mt-2.5 flex items-center justify-between rounded-lg border border-line bg-surface-2 px-3 py-2 text-[11px] text-ink-2">
            <span>
              Tested at <strong className="font-mono tnum text-ink">{reaction.result.speedKmh} km/h</strong> ·{" "}
              {spec.label}
            </span>
            <span className="font-mono tnum">μ = {reaction.result.mu.toFixed(2)}</span>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => startRun(Math.max(20, Math.round(reaction.result!.safeSpeedKmh)))}
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-canvas transition-colors hover:bg-accent-hover"
            >
              <ShieldCheck size={14} />
              Retry at safe speed (<span className="font-mono tnum">{Math.max(20, Math.round(reaction.result.safeSpeedKmh))} km/h</span>)
            </button>
            <button
              type="button"
              onClick={() => startRun(reaction.result!.speedKmh)}
              className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-3"
              title="Run again at same speed"
            >
              <RotateCcw size={14} />
              Retry
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MetricBox({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface-2 p-2.5 text-center">
      <div className="text-[10px] text-ink-2">{label}</div>
      <div className="mt-1 font-mono tnum text-sm font-semibold" style={{ color: accent ?? "#EEEEEE" }}>
        {value}
      </div>
    </div>
  );
}

"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { tx, txKey } from "@/lib/i18n/tx";
import { cn } from "@/lib/utils";
import { ACTS, KIND_COLOR, LANES, type StepKind } from "./sv-timeline-data";
import type { TimelineScene } from "./sv-timeline-scene";

const KIND_LABEL: Record<StepKind, string> = {
  db: txKey("Database write"),
  trig: txKey("Trigger or timer"),
  api: txKey("Call to Store Valley"),
  hook: txKey("Update from Store Valley"),
  phys: txKey("Person or driver"),
};
const KINDS = Object.keys(KIND_LABEL) as StepKind[];
const SPEEDS = [1, 1.75, 0.6];
const STEP_SECONDS = 2.6;
const HOLD_SECONDS = 0.9;

/** Text with `code` between backticks. The step texts are a technical reference kept in English. */
function Code({ text }: { text: string }) {
  return (
    <span dir="ltr" lang="en">
      {text.split("`").map((piece, index) =>
        index % 2 ? (
          <code key={index} className="rounded border border-border bg-muted px-1 font-mono text-[0.88em] break-all">{piece}</code>
        ) : (
          <Fragment key={index}>{piece}</Fragment>
        ),
      )}
    </span>
  );
}

function Dot({ kind }: { kind: StepKind }) {
  return <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: KIND_COLOR[kind] }} aria-hidden />;
}

/**
 * How the Store Valley link works, activity by activity: an animated 3D
 * sequence diagram and the same steps as a list. Read only; it shows what the
 * back office does and calls nothing.
 */
export function SvTimelinePage() {
  const [actIndex, setActIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<TimelineScene | null>(null);
  // What the animation loop reads every frame, kept out of React state so a frame never re-renders the page.
  const live = useRef({ step: 0, progress: 0, playing: true, speed: 1, hold: 0, count: ACTS[0].steps.length });

  const act = ACTS[actIndex];
  const current = act.steps[step];

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) {
      live.current.playing = false;
      live.current.progress = 1;
      setPlaying(false);
    }
    let gone = false;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      const state = live.current;
      if (state.progress < 1) {
        state.progress = Math.min(1, state.progress + (dt * state.speed) / STEP_SECONDS);
      } else if (state.playing) {
        state.hold += dt * state.speed;
        if (state.hold < HOLD_SECONDS) return;
        state.hold = 0;
        if (state.step < state.count - 1) {
          state.step += 1;
          state.progress = 0;
          setStep(state.step);
        } else {
          state.playing = false;
          setPlaying(false);
        }
      }
    };
    raf = requestAnimationFrame(tick);
    void import("./sv-timeline-scene")
      .then(({ mountTimelineScene }) => {
        if (gone || !host.current) return;
        scene.current = mountTimelineScene(host.current, () => live.current);
        scene.current.setSteps(ACTS[0].steps);
      })
      .catch(() => setFailed(true));
    const themes = new MutationObserver(() => scene.current?.setTheme());
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      themes.disconnect();
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  function go(next: number, play: boolean) {
    const state = live.current;
    state.step = Math.max(0, Math.min(state.count - 1, next));
    state.progress = 0;
    state.hold = 0;
    state.playing = play;
    setStep(state.step);
    setPlaying(play);
  }

  function open(index: number) {
    const steps = ACTS[index].steps;
    Object.assign(live.current, { step: 0, progress: 0, hold: 0, playing: true, count: steps.length });
    setActIndex(index);
    setStep(0);
    setPlaying(true);
    scene.current?.setSteps(steps);
  }

  function toggle() {
    const state = live.current;
    if (!state.playing && state.step === state.count - 1 && state.progress >= 1) return go(0, true);
    state.playing = !state.playing;
    setPlaying(state.playing);
  }

  function faster() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    live.current.speed = next;
    setSpeed(next);
  }

  return (
    <div className="space-y-3">
      <PageHeader description={tx("What the back office does for each delivery activity: the database writes, the calls to Store Valley and the signed updates that come back. The step texts are a technical reference in English.")} />

      <div className="flex flex-wrap gap-2">
        {ACTS.map((item, index) => (
          <Button key={item.id} size="sm" variant={index === actIndex ? "default" : "outline"} aria-pressed={index === actIndex} onClick={() => open(index)}>
            <span dir="ltr" lang="en">{item.name}</span>
          </Button>
        ))}
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3 lg:sticky lg:top-3">
          <div ref={host} dir="ltr" className="relative h-[300px] cursor-grab touch-pan-y overflow-hidden rounded-[14px] border border-border bg-card text-foreground active:cursor-grabbing lg:h-[min(56vh,520px)]">
            {failed ? <p className="absolute inset-0 grid place-items-center p-6 text-center text-[13px] text-muted-foreground">{tx("The 3D view could not start in this browser. The steps on this page still work.")}</p> : null}
            <span className="pointer-events-none absolute end-3 top-2 text-[11px] text-muted-foreground">{tx("Drag to turn")}</span>
          </div>

          <div className="h-1 overflow-hidden rounded bg-muted" aria-hidden>
            <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${((step + 1) / act.steps.length) * 100}%` }} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" aria-label={tx("Previous step")} onClick={() => go(step - 1, false)}>
              <ChevronLeft className="rtl:rotate-180" />
            </Button>
            <Button size="sm" onClick={toggle}>
              {playing ? <Pause /> : <Play />} {playing ? tx("Pause") : tx("Play")}
            </Button>
            <Button variant="outline" size="sm" aria-label={tx("Next step")} onClick={() => go(step + 1, false)}>
              <ChevronRight className="rtl:rotate-180" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => go(0, true)}>
              <RotateCcw /> {tx("Restart")}
            </Button>
            <Button variant="outline" size="sm" aria-label={tx("Playback speed")} onClick={faster}>
              <span dir="ltr">{speed}×</span>
            </Button>
            <span className="ms-auto text-[13px] text-muted-foreground tabular-nums">{tx("Step {step} of {total}", { step: step + 1, total: act.steps.length })}</span>
          </div>

          <div className="space-y-1.5 rounded-[14px] bg-card p-4" aria-live="polite">
            <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground">
                <Dot kind={current.k} /> {tx(KIND_LABEL[current.k])}
              </span>
              <span dir="ltr" lang="en">{LANES[current.a]} → {LANES[current.b]}</span>
            </p>
            <h2 className="text-[15px] font-semibold text-heading" dir="ltr" lang="en">{step + 1}. {current.t}</h2>
            <p className="text-[13px] text-foreground"><Code text={current.d} /></p>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-muted-foreground">
            {KINDS.map((kind) => (
              <span key={kind} className="inline-flex items-center gap-1.5"><Dot kind={kind} /> {tx(KIND_LABEL[kind])}</span>
            ))}
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          <div className="space-y-1.5 rounded-[14px] bg-card p-4 text-[13px] text-muted-foreground">
            <h2 className="text-[15px] font-semibold text-heading" dir="ltr" lang="en">{act.name}</h2>
            <p><Code text={act.about} /></p>
            <p><Code text={act.fail} /></p>
          </div>
          <ol className="grid gap-1.5">
            {act.steps.map((item, index) => (
              <li key={index}>
                <button
                  type="button"
                  dir="ltr"
                  aria-current={index === step ? "step" : undefined}
                  onClick={() => go(index, false)}
                  className={cn("grid w-full grid-cols-[28px_minmax(0,1fr)] gap-2 rounded-[10px] border border-border bg-card px-3 py-2.5 text-start text-[13px] hover:border-foreground", index === step && "border-foreground bg-muted")}
                  style={{ borderInlineStartWidth: 3, borderInlineStartColor: KIND_COLOR[item.k] }}
                >
                  <span className="font-mono text-muted-foreground tabular-nums">{index + 1}</span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-foreground" lang="en">{item.t}</span>
                    <span className="block text-[12px] text-muted-foreground" lang="en">{LANES[item.a]} → {LANES[item.b]}</span>
                    {index === step ? <span className="mt-1.5 block text-foreground"><Code text={item.d} /></span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

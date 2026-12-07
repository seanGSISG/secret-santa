import type { Recipient } from "@secret-santa/shared";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { useCallback, useEffect, useRef, useState } from "react";
import { GiftBox } from "@/components/gift-box";
import { formatPartyShort } from "@/lib/format";
import { useFitName, useReducedMotion } from "@/lib/motion";

type RevealStep = "ready" | "stir" | "cracked" | "holding" | "miss" | "open";

const SHAKES_NEEDED = 3;
const HOLD_MS = 1400;
const MISSES_FOR_TAP = 3;
const CONFETTI_COUNT = 30;
const CONFETTI_COLOURS = ["#F6D27A", "#EEF4F8", "#E9565F", "#7CE3BD", "#E7B65A"] as const;

type CopyBlock = {
  title: string;
  sub: string;
  button: string;
  live: string;
};

/**
 * The suspense reveal sequence as a full-viewport takeover of `/`.
 *
 * Normal motion: tease -> three shakes (with progress dots) -> lid tilts and light leaks ->
 * 1.4-second hold (early release shows "It slipped shut.", three failed holds fall back to one
 * tap) -> open with lid flight, flash, confetti, rising avatar, and gold Fraunces name.
 *
 * Reduced motion: one tap opens calmly with no shake, hold, flash, or confetti.
 *
 * `onOpened` fires once, after the open step. Replaying via "Play again" never fires it again.
 *
 * @example
 * <RevealScreen
 *   recipient={assignment.recipient}
 *   partyAt={detail.exchange.partyAt}
 *   onOpened={() => reveal.mutate()}
 *   onDismiss={() => setRevealState("done")}
 * />
 */
export function RevealScreen({
  recipient,
  partyAt,
  onOpened,
  onDismiss,
}: {
  recipient: Recipient;
  partyAt: string;
  onOpened: () => void;
  onDismiss: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const [step, setStep] = useState<RevealStep>("ready");
  const [shakes, setShakes] = useState(0);
  const [tapOpen, setTapOpen] = useState(false);
  const [replayCount, setReplayCount] = useState(0);

  const screenRef = useRef<HTMLElement>(null);
  const giftRef = useRef<HTMLDivElement>(null);
  const burstRef = useRef<HTMLDivElement>(null);
  const whoRef = useRef<HTMLParagraphElement>(null);

  // Mutable animation state stays out of React render cycles so the 1.4 s hold runs at 60 fps.
  const animRef = useRef<{
    step: RevealStep;
    shakes: number;
    misses: number;
    tapOpen: boolean;
    holding: boolean;
    ignoreClick: boolean;
    progress: number;
    last: number;
    frame: number;
  }>({
    step: "ready",
    shakes: 0,
    misses: 0,
    tapOpen: false,
    holding: false,
    ignoreClick: false,
    progress: 0,
    last: 0,
    frame: 0,
  });
  const recordedRef = useRef(false);
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;

  useFitName(whoRef, step === "open" ? recipient.displayName : "", 34);

  const setProgress = useCallback((value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    animRef.current.progress = clamped;
    const screen = screenRef.current;
    if (screen) {
      screen.style.setProperty("--p", clamped.toFixed(4));
      screen.style.setProperty("--g", (clamped * clamped).toFixed(4));
    }
  }, []);

  const stopFrame = useCallback(() => {
    animRef.current.holding = false;
    cancelAnimationFrame(animRef.current.frame);
  }, []);

  const spawnConfetti = useCallback(() => {
    const burst = burstRef.current;
    if (!burst) return;
    burst.replaceChildren();
    for (let index = 0; index < CONFETTI_COUNT; index += 1) {
      const piece = document.createElement("b");
      const angle = (Math.PI * 2 * index) / CONFETTI_COUNT + (index % 3) * 0.21;
      const reach = 130 + ((index * 37) % 110);
      const colour = CONFETTI_COLOURS[index % CONFETTI_COLOURS.length] ?? "#F6D27A";
      piece.className = "rv-p";
      piece.style.setProperty("--dx", `${Math.round(Math.cos(angle) * reach)}px`);
      piece.style.setProperty("--dy", `${Math.round(Math.sin(angle) * reach * 0.72 + 230)}px`);
      piece.style.setProperty("--up", `${-(150 + ((index * 53) % 130))}px`);
      piece.style.setProperty("--rot", `${(index % 2 ? 1 : -1) * (360 + index * 29)}deg`);
      piece.style.setProperty("--t", `${(1.25 + ((index * 17) % 10) / 20).toFixed(2)}s`);
      piece.style.setProperty("--c", colour);
      if (index % 3 === 0) {
        piece.style.setProperty("--br", "50%");
      }
      burst.append(piece);
    }
  }, []);

  const openBox = useCallback(() => {
    stopFrame();
    setProgress(1);
    animRef.current.step = "open";
    setStep("open");
    if (!recordedRef.current) {
      recordedRef.current = true;
      onOpenedRef.current();
    }
    if (!reducedMotion) {
      navigator.vibrate?.([30, 40, 70]);
      spawnConfetti();
    }
  }, [reducedMotion, setProgress, spawnConfetti, stopFrame]);

  const shakeBox = useCallback(() => {
    const anim = animRef.current;
    if (anim.step !== "ready" && anim.step !== "stir") return;
    if (reducedMotion) {
      openBox();
      return;
    }
    anim.shakes += 1;
    setShakes(anim.shakes);
    const gift = giftRef.current;
    if (gift) {
      gift.classList.remove("is-shaking");
      void gift.offsetWidth;
      gift.classList.add("is-shaking");
    }
    navigator.vibrate?.(18);
    const next: RevealStep = anim.shakes >= SHAKES_NEEDED ? "cracked" : "stir";
    anim.step = next;
    setStep(next);
  }, [openBox, reducedMotion]);

  const startHold = useCallback(() => {
    const anim = animRef.current;
    if (anim.step !== "cracked" && anim.step !== "miss") return;
    if (reducedMotion || anim.tapOpen) {
      openBox();
      return;
    }
    cancelAnimationFrame(anim.frame);
    anim.holding = true;
    anim.last = performance.now();
    anim.step = "holding";
    setStep("holding");

    const tick = (now: number) => {
      if (!anim.holding) return;
      const nextProgress = anim.progress + (now - anim.last) / HOLD_MS;
      anim.last = now;
      setProgress(nextProgress);
      if (nextProgress >= 1) {
        openBox();
        return;
      }
      anim.frame = requestAnimationFrame(tick);
    };
    anim.frame = requestAnimationFrame(tick);
  }, [openBox, reducedMotion, setProgress]);

  const endHold = useCallback(
    (fromPointerUp = false) => {
      const anim = animRef.current;
      if (!anim.holding) return;
      stopFrame();
      if (fromPointerUp) {
        anim.ignoreClick = true;
      }
      anim.misses += 1;
      anim.step = "miss";
      if (anim.misses >= MISSES_FOR_TAP) {
        anim.tapOpen = true;
        setTapOpen(true);
      }
      setStep("miss");

      const decay = () => {
        if (anim.step !== "miss" || anim.holding) return;
        setProgress(anim.progress - 0.07);
        if (anim.progress > 0) {
          anim.frame = requestAnimationFrame(decay);
        }
      };
      decay();
    },
    [setProgress, stopFrame],
  );

  const reset = useCallback(() => {
    stopFrame();
    setProgress(0);
    const anim = animRef.current;
    anim.step = "ready";
    anim.shakes = 0;
    anim.misses = 0;
    anim.tapOpen = false;
    anim.ignoreClick = false;
    burstRef.current?.replaceChildren();
    giftRef.current?.classList.remove("is-shaking");
    setShakes(0);
    setTapOpen(false);
    setReplayCount((count) => count + 1);
    setStep("ready");
  }, [setProgress, stopFrame]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(animRef.current.frame);
    };
  }, []);

  const needsHold = (step === "cracked" || step === "miss") && !tapOpen && !reducedMotion;
  const partyShort = formatPartyShort(partyAt);
  const copy = copyFor(step, {
    recipientName: recipient.displayName,
    partyShort,
    reducedMotion,
    tapOpen,
  });

  const handlePrimaryClick = () => {
    if (animRef.current.ignoreClick) {
      animRef.current.ignoreClick = false;
      return;
    }
    if (step === "ready" || step === "stir") {
      shakeBox();
      return;
    }
    if ((step === "cracked" || step === "miss") && (tapOpen || reducedMotion)) {
      openBox();
    }
  };

  const handleHoldPointerDown = (event: React.PointerEvent) => {
    animRef.current.ignoreClick = false;
    if (needsHold) {
      event.preventDefault();
      startHold();
    }
  };

  const handleHoldPointerUp = () => {
    endHold(true);
  };

  const handleHoldPointerAbort = () => {
    endHold(false);
  };

  const handleHoldKeyDown = (event: React.KeyboardEvent) => {
    if ((event.key === " " || event.key === "Enter") && !event.repeat) {
      animRef.current.ignoreClick = false;
      if (needsHold) {
        event.preventDefault();
        startHold();
      }
    }
  };

  const handleHoldKeyUp = (event: React.KeyboardEvent) => {
    if ((event.key === " " || event.key === "Enter") && (step === "holding" || needsHold)) {
      event.preventDefault();
      endHold(false);
    }
  };

  const boxState = step === "open" ? (reducedMotion ? "open" : "opening") : "shut";

  return (
    <section ref={screenRef} className="reveal" data-step={step} aria-label="Match reveal">
      <div className="rv-scene">
        <div className="rv-snow" aria-hidden="true" />
        {/* The box responds to taps and holds alongside the primary button for direct touch use. */}
        <div ref={giftRef} className={cn("rv-gift", step !== "open" && "is-interactive")}>
          <span className="rv-ring" aria-hidden="true" />
          <GiftBox
            key={replayCount}
            state={boxState}
            name={recipient.displayName}
            color={recipient.avatarColor}
            character={recipient.avatarCharacter}
          />
          {step !== "open" && (
            <button
              type="button"
              aria-label={copy.button}
              className="absolute inset-0 z-10 cursor-pointer touch-none rounded-2xl select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--color-gift-gold)"
              onClick={handlePrimaryClick}
              onPointerDown={handleHoldPointerDown}
              onPointerUp={handleHoldPointerUp}
              onPointerCancel={handleHoldPointerAbort}
              onPointerLeave={handleHoldPointerAbort}
              onKeyDown={handleHoldKeyDown}
              onKeyUp={handleHoldKeyUp}
            />
          )}
        </div>
        <div ref={burstRef} className="rv-burst" aria-hidden="true" />
      </div>

      <div className="rv-copy">
        <h1 className="rv-title">{copy.title}</h1>
        {step === "open" && (
          <p ref={whoRef} className="rv-who max-w-full whitespace-nowrap">
            {recipient.displayName}
          </p>
        )}
        <p className="rv-sub">{copy.sub}</p>

        <div className="rv-actions">
          {step === "open" ? (
            <>
              <Link to="/ideas" className="rv-btn rv-btn-primary">
                See their wishlist
              </Link>
              <button type="button" className="rv-btn" onClick={onDismiss}>
                Got it
              </button>
              <button type="button" className="rv-btn rv-btn-text" onClick={reset}>
                Play again
              </button>
            </>
          ) : (
            <button
              type="button"
              className="rv-btn rv-btn-primary"
              onClick={handlePrimaryClick}
              onPointerDown={handleHoldPointerDown}
              onPointerUp={handleHoldPointerUp}
              onPointerCancel={handleHoldPointerAbort}
              onPointerLeave={handleHoldPointerAbort}
              onKeyDown={handleHoldKeyDown}
              onKeyUp={handleHoldKeyUp}
            >
              {copy.button}
            </button>
          )}
        </div>

        {!reducedMotion && (
          <p className="rv-dots" aria-hidden="true">
            <i className={shakes >= 1 && step !== "open" ? "is-on" : undefined} />
            <i className={shakes >= 2 && step !== "open" ? "is-on" : undefined} />
            <i className={shakes >= 3 && step !== "open" ? "is-on" : undefined} />
          </p>
        )}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {copy.live}
      </p>
    </section>
  );
}

/** Returns the headline, subline, button label, and live announcement for each reveal step. */
function copyFor(
  step: RevealStep,
  options: {
    recipientName: string;
    partyShort: string;
    reducedMotion: boolean;
    tapOpen: boolean;
  },
): CopyBlock {
  if (step === "open") {
    return {
      title: "You’re the Secret Santa for",
      sub:
        options.partyShort !== ""
          ? `Keep it secret until ${options.partyShort}.`
          : "Keep it secret until the party.",
      button: "See their wishlist",
      live: `You are the Secret Santa for ${options.recipientName}.`,
    };
  }
  if (options.reducedMotion) {
    return {
      title: "Your match is here.",
      sub: "Tap to open the box.",
      button: "Open the box",
      live: "Your match is ready. Activate the button to open the box.",
    };
  }
  switch (step) {
    case "ready":
      return {
        title: "Your match is here.",
        sub: "Tap the box. Something is inside.",
        button: "Shake the box",
        live: "Your match is ready. Activate the button to shake the box.",
      };
    case "stir":
      return {
        title: "It moved.",
        sub: "Keep going.",
        button: "Shake again",
        live: "The box moved. Activate the button to shake it again.",
      };
    case "cracked":
    case "holding":
      return {
        title: "The ribbon is loose.",
        sub: "Hold the box until it opens.",
        button: "Hold to open",
        live: "The ribbon is loose. Press and hold the button to open the box.",
      };
    case "miss":
      if (options.tapOpen) {
        return {
          title: "The ribbon is loose.",
          sub: "Tap to open it now.",
          button: "Open the box",
          live: "Press the button to open the box.",
        };
      }
      return {
        title: "The ribbon is loose.",
        sub: "It slipped shut. Hold a little longer.",
        button: "Hold to open",
        live: "The box closed. Press and hold the button a little longer.",
      };
  }
}

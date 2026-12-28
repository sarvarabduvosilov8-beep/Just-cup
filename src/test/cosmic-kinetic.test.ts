import { describe, expect, it } from "vitest";
import {
  buildKineticWords,
  COSMIC_BACKGROUNDS,
  COSMIC_EFFECTS,
  COSMIC_FPS,
  COSMIC_FRAME_COUNT,
  COSMIC_LAST_FRAME,
  COSMIC_REFERENCE_CUES,
  getActiveKineticWordIndex,
  getCosmicFrameState,
  getCosmicReferenceCue,
  getCosmicWatermarkOpacity,
  getCosmicWordFitScale,
  getKineticWordUnits,
  scheduleCosmicEffects,
  type KineticWord,
} from "@/lib/studio/cosmic-kinetic";
import {
  buildTimedCaptions,
  CAPTION_WORD_LIMIT,
  getActiveTimedCaption,
} from "@/lib/studio/timed-captions";

function word(text: string, startFrame: number, durationSeconds: number): KineticWord {
  const start = startFrame / COSMIC_FPS;
  return { text, start, end: start + durationSeconds };
}

describe("timed four-word captions", () => {
  it("groups transcript words into timed blocks of four", () => {
    const words = Array.from({ length: 9 }, (_, index) => ({
      text: `word${index + 1}`,
      start: index * 0.25,
      end: index * 0.25 + 0.2,
    }));
    const captions = buildTimedCaptions(
      words.map((item) => item.text).join(" "),
      words,
      3,
    );

    expect(CAPTION_WORD_LIMIT).toBe(4);
    expect(captions.map((caption) => caption.text)).toEqual([
      "word1 word2 word3 word4",
      "word5 word6 word7 word8",
      "word9",
    ]);
    expect(captions[0]).toEqual({ text: "word1 word2 word3 word4", start: 0, end: 0.95 });
    expect(getActiveTimedCaption(captions, 0.4)?.text).toBe("word1 word2 word3 word4");
    expect(getActiveTimedCaption(captions, 1.1)?.text).toBe("word5 word6 word7 word8");
  });

  it("reflows edited text into four-word captions while keeping the audio span", () => {
    const timings = [
      { text: "old1", start: 2, end: 2.2 },
      { text: "old2", start: 2.2, end: 2.4 },
      { text: "old3", start: 2.4, end: 2.6 },
      { text: "old4", start: 2.6, end: 2.8 },
    ];
    const captions = buildTimedCaptions("new words stay editable and add one more", timings, 8);

    expect(captions.map((caption) => caption.text)).toEqual([
      "new words stay editable",
      "and add one more",
    ]);
    expect(captions[0]?.start).toBe(2);
    expect(captions.at(-1)?.end).toBe(2.8);
  });
});

describe("Cosmic Kinetic preview timing", () => {
  it("uses a deterministic 24 fps, 516-frame storyboard", () => {
    expect(COSMIC_FPS).toBe(24);
    expect(COSMIC_FRAME_COUNT).toBe(516);
    expect(COSMIC_FRAME_COUNT / COSMIC_FPS).toBe(21.5);
    expect(getCosmicReferenceCue(6)?.effect).toBe("drop-in");
    expect(getCosmicReferenceCue(18)?.effect).toBe("ghost-zoom");
    expect(getCosmicReferenceCue(75)?.background).toBe("turquoise-tunnel");
    expect(getCosmicReferenceCue(156)?.effect).toBe("stack");
  });

  it("maps lyric words to their timestamps and selects the active word", () => {
    const words = buildKineticWords(
      "SEN YULDUZLAR ICHRA",
      [
        { text: "sen", start: 0.3, end: 0.6 },
        { text: "yulduzlar", start: 0.7, end: 1.1 },
        { text: "ichra", start: 1.2, end: 1.5 },
      ],
      21.5,
    );

    expect(getActiveKineticWordIndex(words, 0.1)).toBe(-1);
    expect(getActiveKineticWordIndex(words, 0.65)).toBe(-1);
    expect(getActiveKineticWordIndex(words, 0.8)).toBe(1);
    expect(getActiveKineticWordIndex(words, 1.15)).toBe(-1);
    expect(getActiveKineticWordIndex(words, 1.6)).toBe(-1);
  });
});

describe("Cosmic Kinetic written timeline", () => {
  it("covers every frame once with all seven backgrounds", () => {
    expect(COSMIC_REFERENCE_CUES[0]?.startFrame).toBe(0);
    expect(COSMIC_REFERENCE_CUES.at(-1)?.endFrame).toBe(COSMIC_LAST_FRAME);
    for (let index = 1; index < COSMIC_REFERENCE_CUES.length; index++) {
      const previous = COSMIC_REFERENCE_CUES[index - 1];
      const current = COSMIC_REFERENCE_CUES[index];
      expect(current?.startFrame).toBe((previous?.endFrame ?? -1) + 1);
    }
    const backgrounds = new Set(COSMIC_REFERENCE_CUES.map((cue) => cue.background));
    expect(backgrounds.size).toBe(7);
    expect(COSMIC_BACKGROUNDS.map((item) => item.letter)).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
    ]);
    for (let frame = 0; frame <= COSMIC_LAST_FRAME; frame += 6) {
      expect(getCosmicReferenceCue(frame)).not.toBeNull();
    }
  });

  it("lists all twelve effects", () => {
    expect(COSMIC_EFFECTS).toHaveLength(12);
    expect(COSMIC_EFFECTS.map((item) => item.id)).toEqual([
      "drop-in",
      "ghost-zoom",
      "giant-pass",
      "ink-reveal",
      "through-letter",
      "letter-by-letter",
      "stack",
      "side-by-side",
      "scatter",
      "echo-tunnel",
      "glow-pulse",
      "outro",
    ]);
  });
});

describe("Cosmic Kinetic adaptive effects", () => {
  it("uses ThroughLetter on strong beats", () => {
    const schedule = scheduleCosmicEffects([word("SEN", 134, 0.4)]);
    expect(schedule[0]?.rule).toBe("strong-beat");
    expect(schedule[0]?.effect).toBe("through-letter");
  });

  it("uses EchoTunnel or GlowPulse on sustained words", () => {
    const schedule = scheduleCosmicEffects([word("YULDUZLAR", 10, 1.6)]);
    expect(schedule[0]?.rule).toBe("sustained");
    expect(["echo-tunnel", "glow-pulse"]).toContain(schedule[0]?.effect);
  });

  it("uses Stack or SideBySide on 2–3 word runs", () => {
    const words = [word("BIR", 10, 0.3), word("IKKI", 18, 0.3), word("UCH", 26, 0.3)];
    const schedule = scheduleCosmicEffects(words);
    expect(schedule.map((item) => item.rule)).toEqual([
      "multiword-run",
      "multiword-run",
      "multiword-run",
    ]);
    for (const item of schedule) {
      expect(["stack", "side-by-side"]).toContain(item.effect);
    }
  });

  it("uses DropIn or GhostZoom on isolated short words", () => {
    const words = [word("SALOM", 10, 1.5), word("SEN", 47, 0.3), word("DUNYO", 55, 1.5)];
    const schedule = scheduleCosmicEffects(words);
    expect(schedule[1]?.rule).toBe("short");
    expect(["drop-in", "ghost-zoom"]).toContain(schedule[1]?.effect);
  });

  it("never repeats an effect twice in a row and is deterministic", () => {
    const words = [
      word("BIR", 10, 0.3),
      word("IKKI", 18, 0.3),
      word("UCH", 26, 1.5),
      word("TORT", 64, 0.3),
      word("BESH", 72, 1.4),
      word("OLTI", 108, 0.4),
      word("YETTI", 120, 0.3),
      word("SAKKIZ", 130, 0.4),
      word("TOQQIZ", 140, 1.5),
      word("ON", 180, 0.3),
    ];
    const first = scheduleCosmicEffects(words);
    const second = scheduleCosmicEffects(words);
    expect(first).toEqual(second);
    for (let index = 1; index < first.length; index++) {
      expect(first[index]?.effect).not.toBe(first[index - 1]?.effect);
    }
  });

  it("assigns Outro to words in the outro section", () => {
    const schedule = scheduleCosmicEffects([word("OXIRGI", 480, 0.5)]);
    expect(schedule[0]).toEqual({ wordIndex: 0, effect: "outro", rule: "outro" });
  });
});

describe("Cosmic Kinetic frame state", () => {
  it("follows the timeline background and honours manual overrides", () => {
    expect(getCosmicFrameState(75, { words: [] }).background).toBe("turquoise-tunnel");
    expect(getCosmicFrameState(75, { words: [], background: "liquid-chrome" }).background).toBe(
      "liquid-chrome",
    );
    expect(getCosmicFrameState(210, { words: [] }).background).toBe("nebula");
    expect(getCosmicFrameState(210, { words: [], hasMedia: true }).background).toBe("user-media");
  });

  it("fades the watermark only inside its timeline window", () => {
    expect(getCosmicWatermarkOpacity(444, true)).toBeCloseTo(1 / 3);
    expect(getCosmicWatermarkOpacity(450, true)).toBe(1);
    expect(getCosmicWatermarkOpacity(462, true)).toBeCloseTo(1 / 3);
    expect(getCosmicWatermarkOpacity(463, true)).toBe(0);
    expect(getCosmicWatermarkOpacity(450, false)).toBe(0);
  });

  it("flashes the brand at the end and fades to black", () => {
    expect(getCosmicFrameState(500, { words: [] }).brandFlash).toMatchObject({
      text: "JUSTCUP",
      color: "#EEE8D8",
    });
    expect(getCosmicFrameState(503, { words: [] }).brandFlash).toMatchObject({
      text: "COSMIC",
      color: "#2FB8B0",
    });
    expect(getCosmicFrameState(512, { words: [] }).brandFlash).toBeNull();
    expect(getCosmicFrameState(512, { words: [] }).blackoutOpacity).toBeGreaterThan(0);
    expect(getCosmicFrameState(515, { words: [] }).blackoutOpacity).toBe(1);
  });

  it("applies the manual effect override and flashes on strong beats", () => {
    const state = getCosmicFrameState(10, {
      words: [word("SEN", 10, 0.6)],
      effect: "scatter",
    });
    expect(state.effect).toBe("scatter");
    expect(state.activeWordIndex).toBe(0);
    expect(getCosmicFrameState(134, { words: [] }).flash).toBeGreaterThan(0.5);
  });

  it("stays deterministic across the six-frame check grid", () => {
    const words = [word("SEN", 12, 0.4), word("YULDUZLAR", 150, 1.5), word("ICHRA", 400, 0.5)];
    for (let frame = 0; frame <= 510; frame += 6) {
      const first = getCosmicFrameState(frame, { words, watermark: true });
      const second = getCosmicFrameState(frame, { words, watermark: true });
      expect(first).toEqual(second);
      expect(first.flash).toBeGreaterThanOrEqual(0);
      expect(first.flash).toBeLessThanOrEqual(1);
      expect(first.introProgress).toBeGreaterThanOrEqual(0);
      expect(first.introProgress).toBeLessThanOrEqual(1);
    }
  });
});

describe("Cosmic Kinetic word fitting", () => {
  it("keeps Uzbek apostrophes and fits long words without cutting them", () => {
    const words = buildKineticWords("O‘ZBEKISTON G‘URURI", [], 2);
    expect(words.map((item) => item.text)).toEqual(["O‘ZBEKISTON", "G‘URURI"]);
    expect(getKineticWordUnits("O‘Z")).toBeLessThan(getKineticWordUnits("OOZ"));
    expect(getCosmicWordFitScale("JUDAUZUNSOZBILAN")).toBeLessThan(0.6);
    expect(getCosmicWordFitScale("SEN")).toBeGreaterThan(1);
  });
});

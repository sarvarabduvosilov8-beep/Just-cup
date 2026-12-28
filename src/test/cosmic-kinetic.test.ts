import { describe, expect, it } from "vitest";
import {
  buildKineticWords,
  COSMIC_FRAME_COUNT,
  COSMIC_FPS,
  getActiveKineticWordIndex,
  getCosmicReferenceCue,
} from "@/lib/studio/cosmic-kinetic";
import {
  buildTimedCaptions,
  CAPTION_WORD_LIMIT,
  getActiveTimedCaption,
} from "@/lib/studio/timed-captions";

describe("timed four-word captions", () => {
  it("groups transcript words into timed blocks of four", () => {
    const words = Array.from({ length: 9 }, (_, index) => ({
      text: `word${index + 1}`,
      start: index * 0.25,
      end: index * 0.25 + 0.2,
    }));
    const captions = buildTimedCaptions(
      words.map((word) => word.text).join(" "),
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

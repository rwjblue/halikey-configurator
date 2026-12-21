/**
 * International Morse code encoder, <prosign> parser, and ARRL Farnsworth +
 * custom-weights timing calculator for HaliKey Pro. Pure DOM-free module.
 */

export const MORSE_TABLE = Object.freeze({
  A: ".-",
  B: "-...",
  C: "-.-.",
  D: "-..",
  E: ".",
  F: "..-.",
  G: "--.",
  H: "....",
  I: "..",
  J: ".---",
  K: "-.-",
  L: ".-..",
  M: "--",
  N: "-.",
  O: "---",
  P: ".--.",
  Q: "--.-",
  R: ".-.",
  S: "...",
  T: "-",
  U: "..-",
  V: "...-",
  W: ".--",
  X: "-..-",
  Y: "-.--",
  Z: "--..",
  "0": "-----",
  "1": ".----",
  "2": "..---",
  "3": "...--",
  "4": "....-",
  "5": ".....",
  "6": "-....",
  "7": "--...",
  "8": "---..",
  "9": "----.",
  ".": ".-.-.-",
  ",": "--..--",
  "?": "..--..",
  "/": "-..-.",
  "=": "-...-",
  "+": ".-.-.",
  "-": "-....-",
  "@": ".--.-.",
  "(": "-.--.",
  ")": "-.--.-",
  ":": "---...",
  ";": "-.-.-.",
  '"': ".-..-.",
  "'": ".----.",
  "!": "-.-.--",
  "&": ".-...",
});

export const COMMON_PROSIGNS = Object.freeze([
  { token: "<ar>", label: "<AR>", meaning: "End of message (.-.-.)" },
  { token: "<sk>", label: "<SK>", meaning: "End of contact (...-.-)" },
  { token: "<bt>", label: "<BT>", meaning: "Pause / break (-...-)" },
  { token: "<kn>", label: "<KN>", meaning: "Go ahead, named station only (-.--.)" },
  { token: "<bk>", label: "<BK>", meaning: "Break-in (-...-.-)" },
  { token: "<hh>", label: "<HH>", meaning: "8-dit error (........)" },
]);

/**
 * Compute dit, dah, intra-element, inter-character, and inter-word durations
 * in milliseconds from HaliKey Pro settings.
 */
export function computeMorseTiming(settings) {
  const charWpm = Math.max(5, Math.min(60, Number(settings?.wpm ?? 20)));
  const wordWpmRaw = settings?.wordWpm;
  const wordWpm =
    wordWpmRaw !== null && wordWpmRaw !== undefined && Number(wordWpmRaw) > 0
      ? Math.max(5, Math.min(charWpm, Number(wordWpmRaw)))
      : charWpm;
  const weights = settings?.weights || { dah: 3, charSpace: 3, wordSpace: 7 };
  const dahUnits = Number(weights.dah ?? 3);
  const charUnits = Number(weights.charSpace ?? 3);
  const wordUnits = Number(weights.wordSpace ?? 7);

  const ditMs = 1200 / charWpm;
  const dahMs = ditMs * dahUnits;
  const intraMs = ditMs;

  if (wordWpm >= charWpm) {
    return {
      charWpm,
      wordWpm: charWpm,
      ditMs,
      dahMs,
      intraMs,
      charSpaceMs: ditMs * charUnits,
      wordSpaceMs: ditMs * wordUnits,
    };
  }

  // Standard ARRL Farnsworth extra spacing distributed across 19 inter-char/word units.
  const ta = (60000 * charWpm - 37200 * wordWpm) / (charWpm * wordWpm);
  const baseUnit = ta / 19;
  const charSpaceMs = Math.max(ditMs * charUnits, baseUnit * charUnits);
  const wordSpaceMs = Math.max(ditMs * wordUnits, baseUnit * wordUnits);

  return {
    charWpm,
    wordWpm,
    ditMs,
    dahMs,
    intraMs,
    charSpaceMs,
    wordSpaceMs,
  };
}

/**
 * Tokenize a message string into sendable items, honoring HaliKey Pro's <...>
 * prosign run-together rule (stopped by `>` or whitespace).
 * Returns [{ kind: 'char'|'prosign'|'space', text, pattern }]
 */
export function tokenizeMessage(text) {
  const src = String(text ?? "").trim();
  const tokens = [];
  let i = 0;
  let inSpace = false;

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      if (!inSpace && tokens.length > 0) {
        tokens.push({ kind: "space", text: " ", pattern: "" });
        inSpace = true;
      }
      i++;
      continue;
    }
    inSpace = false;

    if (ch === "<") {
      // Run-together prosign until '>' or whitespace.
      let j = i + 1;
      let run = "";
      let pattern = "";
      while (j < src.length && src[j] !== ">" && !/\s/.test(src[j])) {
        const up = src[j].toUpperCase();
        run += up;
        if (MORSE_TABLE[up]) pattern += MORSE_TABLE[up];
        j++;
      }
      if (j < src.length && src[j] === ">") j++;
      if (pattern) {
        tokens.push({ kind: "prosign", text: `<${run}>`, pattern });
      }
      i = j;
      continue;
    }

    const up = ch.toUpperCase();
    const pat = MORSE_TABLE[up];
    if (pat) {
      tokens.push({ kind: "char", text: up, pattern: pat });
    }
    i++;
  }

  return tokens;
}

/**
 * Build a flat timeline of key-on/key-off segments for a message:
 * [{ on: boolean, durationMs: number, label: string, charIndex: number }]
 */
export function buildMessageTimeline(text, settings) {
  const timing = computeMorseTiming(settings);
  const tokens = tokenizeMessage(text);
  const segments = [];
  let displayPos = 0;

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.kind === "space") {
      // Replace trailing charSpace with wordSpace.
      if (segments.length > 0 && !segments[segments.length - 1].on) {
        segments[segments.length - 1].durationMs = timing.wordSpaceMs;
      } else {
        segments.push({ on: false, durationMs: timing.wordSpaceMs, label: " ", charIndex: displayPos });
      }
      displayPos += 1;
      continue;
    }

    const pat = tok.pattern;
    for (let k = 0; k < pat.length; k++) {
      const sym = pat[k];
      segments.push({
        on: true,
        durationMs: sym === "-" ? timing.dahMs : timing.ditMs,
        label: tok.text,
        charIndex: displayPos,
      });
      const isLastElem = k === pat.length - 1;
      const hasMoreTokens = t < tokens.length - 1;
      if (!isLastElem) {
        segments.push({ on: false, durationMs: timing.intraMs, label: tok.text, charIndex: displayPos });
      } else if (hasMoreTokens) {
        segments.push({ on: false, durationMs: timing.charSpaceMs, label: tok.text, charIndex: displayPos });
      }
    }
    displayPos += tok.text.length;
  }

  return segments;
}

export function estimateMessageDurationMs(text, settings) {
  return buildMessageTimeline(text, settings).reduce((sum, seg) => sum + seg.durationMs, 0);
}

export function encodeMorseDisplay(text) {
  const tokens = tokenizeMessage(text);
  return tokens
    .map((tok) => {
      if (tok.kind === "space") return " / ";
      return tok.pattern.replace(/\./g, "·").replace(/-/g, "−");
    })
    .join(" ")
    .replace(/\s+\/\s+/g, "   /   ");
}

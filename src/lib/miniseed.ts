/**
 * Small miniSEED 2.x parser for the NRCan FDSN service.
 *
 * Supports concatenated fixed-length records with blockette 1000 and the
 * numeric encodings used by NRCan (int16, int24, int32, float32, float64).
 * Steim-compressed records are rejected with a clear error instead of being
 * decoded incorrectly.
 */

export interface MiniSeedTrace {
  network: string;
  station: string;
  location: string;
  channel: string;
  /** UTC timestamps in ms, oldest first. */
  times: number[];
  /** Decoded sample values, same order as times. */
  values: number[];
}

interface TraceSamples {
  network: string;
  station: string;
  location: string;
  channel: string;
  samples: { time: number; value: number }[];
}

const MIN_RECORD_LENGTH_EXP = 6;
const MAX_RECORD_LENGTH_EXP = 20;

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[start + i]);
  return out.replace(/\0/g, " ").trim();
}

function sampleRate(factor: number, multiplier: number): number {
  const factorRate = factor > 0 ? factor : factor < 0 ? -1 / factor : 0;
  const multiplierFactor = multiplier > 0 ? multiplier : multiplier < 0 ? -1 / multiplier : 1;
  return factorRate * multiplierFactor;
}

function toBytes(input: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return new Uint8Array(input);
}

/**
 * Parse one or more concatenated miniSEED 2.x records.
 * Throws an Error with a short German message for truncated or unsupported data.
 */
export function parseMiniSeed(input: ArrayBuffer | ArrayBufferView): MiniSeedTrace[] {
  const bytes = toBytes(input);
  if (bytes.byteLength < 48) throw new Error("miniSEED: Daten zu kurz");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const grouped = new Map<string, TraceSamples>();
  let offset = 0;

  while (offset < bytes.byteLength) {
    if (offset + 48 > bytes.byteLength) throw new Error("miniSEED: Datensatz unvollständig");

    const station = ascii(bytes, offset + 8, 5);
    const location = ascii(bytes, offset + 13, 2);
    const channel = ascii(bytes, offset + 15, 3);
    const network = ascii(bytes, offset + 18, 2);
    const year = view.getUint16(offset + 20, false);
    const dayOfYear = view.getUint16(offset + 22, false);
    const hour = bytes[offset + 24];
    const minute = bytes[offset + 25];
    const second = bytes[offset + 26];
    const millisecond = view.getUint16(offset + 28, false);
    const sampleCount = view.getUint16(offset + 30, false);
    const rateFactor = view.getInt16(offset + 32, false);
    const rateMultiplier = view.getInt16(offset + 34, false);
    const blocketteCount = bytes[offset + 39];
    let dataStart = view.getUint16(offset + 44, false);
    let blockette = view.getUint16(offset + 46, false);

    let encoding = -1;
    let wordOrder = 1;
    let recordLengthExp = 0;
    const seen = new Set<number>();
    for (let i = 0; i < Math.max(blocketteCount, 1); i++) {
      if (blockette < 48 || offset + blockette + 8 > bytes.byteLength) break;
      if (seen.has(blockette)) break;
      seen.add(blockette);
      const type = view.getUint16(offset + blockette, false);
      const next = view.getUint16(offset + blockette + 2, false);
      if (type === 1000) {
        encoding = bytes[offset + blockette + 4];
        wordOrder = bytes[offset + blockette + 5];
        recordLengthExp = bytes[offset + blockette + 6];
        break;
      }
      if (next === 0) break;
      blockette = next;
    }

    if (recordLengthExp < MIN_RECORD_LENGTH_EXP || recordLengthExp > MAX_RECORD_LENGTH_EXP) {
      throw new Error("miniSEED: Blockette 1000 oder gültige Satzlänge fehlt");
    }
    const recordLength = 2 ** recordLengthExp;
    if (offset + recordLength > bytes.byteLength) {
      throw new Error("miniSEED: Datensatz unvollständig");
    }
    if (dataStart < 48 || dataStart >= recordLength) {
      throw new Error("miniSEED: ungültiger Datenbeginn");
    }

    if (
      year < 1900 ||
      year > 2200 ||
      dayOfYear < 1 ||
      dayOfYear > 366 ||
      hour > 23 ||
      minute > 59 ||
      second > 60 ||
      millisecond > 999
    ) {
      throw new Error("miniSEED: ungültiger Zeitstempel");
    }
    const startMs = Date.UTC(year, 0, dayOfYear, hour, minute, second, millisecond);
    if (!Number.isFinite(startMs)) throw new Error("miniSEED: ungültiger Zeitstempel");

    const rate = sampleRate(rateFactor, rateMultiplier);
    let bytesPerSample: number;
    switch (encoding) {
      case 1:
        bytesPerSample = 2;
        break;
      case 2:
        bytesPerSample = 3;
        break;
      case 3:
      case 4:
        bytesPerSample = 4;
        break;
      case 5:
        bytesPerSample = 8;
        break;
      default:
        throw new Error(`miniSEED: Kodierung ${encoding} wird nicht unterstützt`);
    }
    if (dataStart + sampleCount * bytesPerSample > recordLength) {
      throw new Error("miniSEED: Datenbereich unvollständig");
    }

    const key = `${network}|${station}|${location}|${channel}`;
    let trace = grouped.get(key);
    if (!trace) {
      trace = { network, station, location, channel, samples: [] };
      grouped.set(key, trace);
    }
    const littleEndian = wordOrder === 0;
    for (let i = 0; i < sampleCount; i++) {
      const pos = offset + dataStart + i * bytesPerSample;
      let value: number;
      if (encoding === 1) {
        value = view.getInt16(pos, littleEndian);
      } else if (encoding === 2) {
        const b0 = bytes[pos];
        const b1 = bytes[pos + 1];
        const b2 = bytes[pos + 2];
        let raw = littleEndian ? b0 | (b1 << 8) | (b2 << 16) : (b0 << 16) | (b1 << 8) | b2;
        if (raw & 0x800000) raw -= 0x1000000;
        value = raw;
      } else if (encoding === 3) {
        value = view.getInt32(pos, littleEndian);
      } else if (encoding === 4) {
        value = view.getFloat32(pos, littleEndian);
      } else {
        value = view.getFloat64(pos, littleEndian);
      }
      if (!Number.isFinite(value)) continue;
      const time = startMs + (rate > 0 ? Math.round((i * 1000) / rate) : 0);
      trace.samples.push({ time, value });
    }

    offset += recordLength;
  }

  return [...grouped.values()].map((trace) => {
    trace.samples.sort((a, b) => a.time - b.time);
    return {
      network: trace.network,
      station: trace.station,
      location: trace.location,
      channel: trace.channel,
      times: trace.samples.map((sample) => sample.time),
      values: trace.samples.map((sample) => sample.value),
    };
  });
}

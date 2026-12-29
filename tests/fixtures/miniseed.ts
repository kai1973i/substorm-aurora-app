export interface MiniSeedRecordOptions {
  station?: string;
  location?: string;
  channel?: string;
  network?: string;
  startMs: number;
  values: number[];
  encoding?: 1 | 2 | 3 | 4 | 5;
  bigEndian?: boolean;
  rateFactor?: number;
  rateMultiplier?: number;
  recordLength?: number;
  sequence?: string;
}

/**
 * Build a single fixed-length miniSEED 2.x record with blockette 1000.
 * Used by tests to mirror the NRCan FDSN layout (one float32 sample per record).
 */
export function buildMiniSeedRecord(options: MiniSeedRecordOptions): Buffer {
  const {
    station = "SNK",
    location = "R0",
    channel = "UFX",
    network = "C2",
    startMs,
    values,
    encoding = 4,
    bigEndian = true,
    rateFactor = -60,
    rateMultiplier = -1,
    recordLength = 512,
    sequence = "000001",
  } = options;
  const buf = Buffer.alloc(recordLength);
  const date = new Date(startMs);
  const year = date.getUTCFullYear();
  const dayOfYear =
    Math.floor(
      (Date.UTC(year, date.getUTCMonth(), date.getUTCDate()) - Date.UTC(year, 0, 1)) / 86_400_000,
    ) + 1;
  const recordLengthExp = Math.log2(recordLength);
  if (!Number.isInteger(recordLengthExp)) throw new Error("recordLength must be a power of two");

  const writeAscii = (text: string, offset: number, length: number) => {
    buf.write(text.slice(0, length).padEnd(length, " "), offset, length, "ascii");
  };

  writeAscii(sequence, 0, 6);
  buf[6] = "D".charCodeAt(0);
  buf[7] = 0x20;
  writeAscii(station, 8, 5);
  writeAscii(location, 13, 2);
  writeAscii(channel, 15, 3);
  writeAscii(network, 18, 2);
  buf.writeUInt16BE(year, 20);
  buf.writeUInt16BE(dayOfYear, 22);
  buf[24] = date.getUTCHours();
  buf[25] = date.getUTCMinutes();
  buf[26] = date.getUTCSeconds();
  buf[27] = 0;
  buf.writeUInt16BE(date.getUTCMilliseconds(), 28);
  buf.writeUInt16BE(values.length, 30);
  buf.writeInt16BE(rateFactor, 32);
  buf.writeInt16BE(rateMultiplier, 34);
  buf[36] = 0;
  buf[37] = 0;
  buf[38] = 0;
  buf[39] = 1;
  buf.writeInt32BE(0, 40);
  const dataStart = 56;
  buf.writeUInt16BE(dataStart, 44);
  buf.writeUInt16BE(48, 46);

  buf.writeUInt16BE(1000, 48);
  buf.writeUInt16BE(0, 50);
  buf[52] = encoding;
  buf[53] = bigEndian ? 1 : 0;
  buf[54] = recordLengthExp;
  buf[55] = 0;

  const littleEndian = !bigEndian;
  const bytesPerSample = encoding === 1 ? 2 : encoding === 2 ? 3 : encoding === 5 ? 8 : 4;
  if (dataStart + values.length * bytesPerSample > recordLength) {
    throw new Error("record too short for samples");
  }
  values.forEach((value, index) => {
    const pos = dataStart + index * bytesPerSample;
    if (encoding === 1) {
      if (bigEndian) buf.writeInt16BE(value, pos);
      else buf.writeInt16LE(value, pos);
    } else if (encoding === 2) {
      const raw = value < 0 ? value + 0x1000000 : value;
      if (bigEndian) {
        buf[pos] = (raw >> 16) & 0xff;
        buf[pos + 1] = (raw >> 8) & 0xff;
        buf[pos + 2] = raw & 0xff;
      } else {
        buf[pos] = raw & 0xff;
        buf[pos + 1] = (raw >> 8) & 0xff;
        buf[pos + 2] = (raw >> 16) & 0xff;
      }
    } else if (encoding === 3) {
      if (bigEndian) buf.writeInt32BE(value, pos);
      else buf.writeInt32LE(value, pos);
    } else if (encoding === 4) {
      if (bigEndian) buf.writeFloatBE(value, pos);
      else buf.writeFloatLE(value, pos);
    } else if (bigEndian) {
      buf.writeDoubleBE(value, pos);
    } else {
      buf.writeDoubleLE(value, pos);
    }
  });
  return buf;
}

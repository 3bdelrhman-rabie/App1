import { loadMediaBlob, saveMediaBlob } from './db';
import type { CompressionResult, MediaAttachment, MediaKind, MediaOwnerType, MediaSlot } from '../domain/types';

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return 'sha256-unavailable';
}

// Standard RFC-1321 MD5 implementation (32-char lowercase hex matching Google Drive md5Checksum)
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

export function computeMd5Hex(bytes: Uint8Array): string {
  const origLen = bytes.length;
  const bitLen = BigInt(origLen) * 8n;
  const padZeroBytes = (56 - ((origLen + 1) % 64) + 64) % 64;
  const totalLen = origLen + 1 + padZeroBytes + 8;
  const msg = new Uint8Array(totalLen);
  msg.set(bytes, 0);
  msg[origLen] = 0x80;

  const dv = new DataView(msg.buffer);
  dv.setUint32(totalLen - 8, Number(bitLen & 0xffffffffn), true);
  dv.setUint32(totalLen - 4, Number((bitLen >> 32n) & 0xffffffffn), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const M = new Uint32Array(16);
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      M[j] = dv.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      const s = MD5_S[i];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const outBytes = new Uint8Array(16);
  const outDv = new DataView(outBytes.buffer);
  outDv.setUint32(0, a0, true);
  outDv.setUint32(4, b0, true);
  outDv.setUint32(8, c0, true);
  outDv.setUint32(12, d0, true);

  return Array.from(outBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildDriveMediaFileName(params: {
  ownerCode: string;
  slot: MediaSlot;
  timestampIso: string;
  seqIndex: number;
  ext: string;
}): string {
  const slotPrefix =
    params.slot === 'INTAKE'
      ? 'intake'
      : params.slot === 'POST_REPAIR'
      ? 'post_repair'
      : params.slot === 'AUDIO_CONVERSATION'
      ? 'audio_conversation'
      : params.slot === 'AUDIO_HANDOVER'
      ? 'audio_handover'
      : params.slot === 'EXPENSE_RECEIPT'
      ? 'expense_receipt'
      : 'photo';

  const d = new Date(params.timestampIso);
  const validDate = !Number.isNaN(d.getTime()) ? d : new Date();
  const yyyy = String(validDate.getFullYear());
  const MM = String(validDate.getMonth() + 1).padStart(2, '0');
  const dd = String(validDate.getDate()).padStart(2, '0');
  const HH = String(validDate.getHours()).padStart(2, '0');
  const mm = String(validDate.getMinutes()).padStart(2, '0');
  const idx = String(Math.max(1, params.seqIndex)).padStart(2, '0');
  const cleanExt = params.ext.startsWith('.') ? params.ext : params.ext ? `.${params.ext}` : '';
  return `${params.ownerCode}_${slotPrefix}_${yyyy}${MM}${dd}-${HH}${mm}_${idx}${cleanExt}`;
}

export function dataUrlToBlobMedia(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return new Blob([dataUrl], { type: 'application/octet-stream' });
  }
  const header = dataUrl.slice(0, commaIdx);
  const mimeMatch = /data:([^;]+)/.exec(header);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const base64 = dataUrl.slice(commaIdx + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function resolveMediaBinaryBlob(media: MediaAttachment): Promise<Blob | null> {
  const storedBlob = await loadMediaBlob(media.uuid);
  if (storedBlob) return storedBlob;
  if (media.localDataUrl) return dataUrlToBlobMedia(media.localDataUrl);
  return null;
}

function readImageDimensionsAndCompress(
  file: File,
  longEdgePx: number
): Promise<{
  dataUrl: string;
  blob: Blob;
  thumbUrl: string;
  width: number;
  height: number;
  processedSize: number;
  compressionResult: CompressionResult;
  compressionNote: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const origUrl = String(reader.result);
      const img = new Image();
      img.onerror = () => {
        resolve({
          dataUrl: origUrl,
          blob: file,
          thumbUrl: origUrl,
          width: 0,
          height: 0,
          processedSize: file.size,
          compressionResult: 'FAILED_USED_ORIGINAL',
          compressionNote: 'تعذر ضغط الصورة؛ تم حفظ الأصل',
        });
      };
      img.onload = () => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const maxDim = Math.max(w, h);
        const scale = maxDim > longEdgePx ? longEdgePx / maxDim : 1;
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            dataUrl: origUrl,
            blob: file,
            thumbUrl: origUrl,
            width: w,
            height: h,
            processedSize: file.size,
            compressionResult: 'SKIPPED_UNSUPPORTED',
            compressionNote: 'تم الاحتفاظ بالأصل',
          });
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.8);
        const compressedBlob = dataUrlToBlobMedia(compressedUrl);
        const approxBytes = compressedBlob.size;

        const thumbScale = Math.min(1, 240 / Math.max(targetW, targetH));
        const tCanvas = document.createElement('canvas');
        tCanvas.width = Math.max(1, Math.round(targetW * thumbScale));
        tCanvas.height = Math.max(1, Math.round(targetH * thumbScale));
        tCanvas.getContext('2d')?.drawImage(img, 0, 0, tCanvas.width, tCanvas.height);
        const thumbUrl = tCanvas.toDataURL('image/jpeg', 0.65);

        if (maxDim <= longEdgePx && approxBytes >= file.size * 0.95) {
          resolve({
            dataUrl: origUrl,
            blob: file,
            thumbUrl,
            width: w,
            height: h,
            processedSize: file.size,
            compressionResult: 'SKIPPED_ALREADY_SMALL',
            compressionNote: 'الحجم مناسب مسبقاً — تم الإبقاء على الأصل',
          });
        } else {
          const pct = Math.max(0, Math.round((1 - approxBytes / Math.max(1, file.size)) * 100));
          resolve({
            dataUrl: compressedUrl,
            blob: compressedBlob,
            thumbUrl,
            width: targetW,
            height: targetH,
            processedSize: approxBytes,
            compressionResult: 'COMPRESSED',
            compressionNote: `تم الضغط (−${pct}%)`,
          });
        }
      };
      img.src = origUrl;
    };
    reader.readAsDataURL(file);
  });
}

export async function processMediaFile(params: {
  file: File;
  ownerType: MediaOwnerType;
  ownerUuid: string | null;
  draftUuid: string | null;
  slot: MediaSlot;
  label: string;
  photoLongEdgePx: number;
  audioConsentGiven?: boolean;
}): Promise<MediaAttachment> {
  const { file, ownerType, ownerUuid, draftUuid, slot, label, photoLongEdgePx, audioConsentGiven } =
    params;
  const nowIso = new Date().toISOString();
  const uuid = 'med-' + crypto.randomUUID();

  let kind: MediaKind = 'IMAGE';
  if (file.type.startsWith('video/')) kind = 'VIDEO';
  else if (file.type.startsWith('audio/')) kind = 'AUDIO';

  let localDataUrl: string | null = null;
  let thumbUrl: string | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let processedSize: number | null = file.size;
  let compressionResult: CompressionResult = 'SKIPPED_ALREADY_SMALL';
  let compressionNote = 'جاهز للرفع';
  let finalBlob: Blob = file;

  if (kind === 'IMAGE') {
    const res = await readImageDimensionsAndCompress(file, photoLongEdgePx);
    localDataUrl = res.dataUrl;
    thumbUrl = res.thumbUrl;
    width = res.width;
    height = res.height;
    processedSize = res.processedSize;
    compressionResult = res.compressionResult;
    compressionNote = res.compressionNote;
    finalBlob = res.blob;
  } else {
    // Store all audio/video binaries in IDB media_blobs (supports large > 8MB videos!)
    await saveMediaBlob(uuid, file);
    if (file.size <= 8 * 1024 * 1024) {
      localDataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
    } else {
      localDataUrl = 'idb-blob://' + uuid;
    }
    compressionResult = 'SKIPPED_UNSUPPORTED';
    compressionNote =
      kind === 'VIDEO'
        ? `ملف فيديو (${(file.size / (1024 * 1024)).toFixed(1)} MB) — محفوظ محلياً للرفع`
        : 'ملف صوتي مرفوع يدوياً بموافقة العميل';
  }

  if (kind === 'IMAGE') {
    await saveMediaBlob(uuid, finalBlob);
  }

  const finalBuffer = await finalBlob.arrayBuffer();
  const sha256 = await computeSha256Hex(finalBuffer);
  const md5 = computeMd5Hex(new Uint8Array(finalBuffer));

  return {
    uuid,
    ownerType,
    ownerUuid,
    draftUuid,
    slot,
    kind,
    label: label.trim() || file.name,
    originalName: file.name,
    mimeType: finalBlob.type || file.type || 'application/octet-stream',
    originalSize: file.size,
    processedSize,
    compressionResult,
    compressionNote,
    localDataUrl,
    thumbnailDataUrl: thumbUrl,
    md5,
    sha256,
    durationSec: null,
    width,
    height,
    status: 'PENDING',
    waitReason: ownerUuid ? 'WAIT_AUTH' : 'WAIT_RECORD_SAVE',
    driveFileId: null,
    bytesUploaded: 0,
    attempts: 0,
    lastError: null,
    audioConsentGiven: Boolean(audioConsentGiven),
    audioConsentAt: audioConsentGiven ? nowIso : null,
    uploadedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    revision: 1,
    deletedAt: null,
  };
}

export function estimateMediaCacheBytes(media: MediaAttachment[]): number {
  return media.reduce((sum, m) => {
    const dLen = m.localDataUrl && !m.localDataUrl.startsWith('idb-blob://') ? m.localDataUrl.length : 0;
    const tLen = m.thumbnailDataUrl ? m.thumbnailDataUrl.length : 0;
    const blobBytes = m.localDataUrl?.startsWith('idb-blob://') ? (m.processedSize ?? m.originalSize) : 0;
    return sum + blobBytes + Math.round(((dLen + tLen) * 3) / 4);
  }, 0);
}

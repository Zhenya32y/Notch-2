import { TicketAttemptRecord, UserQuestionProgress } from '../types/quiz';
import { decodeProgressTransferCode } from './firebase';

const B64URL =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encodeStatusBits(status: UserQuestionProgress['status']): number {
  if (status === 'correct') return 1;
  if (status === 'mistake') return 2;
  if (status === 'mastered') return 3;
  return 0;
}

function decodeStatusBits(bits: number): UserQuestionProgress['status'] {
  if (bits === 1) return 'correct';
  if (bits === 2) return 'mistake';
  if (bits === 3) return 'mastered';
  return 'unseen';
}

function packItem(item?: UserQuestionProgress): number {
  if (!item) return 0;
  const statusBits = encodeStatusBits(item.status);
  const bmBit = item.bookmarked ? 4 : 0;
  return statusBits | bmBit;
}

/**
 * Packs all 417 questions (3 bits each -> 2 questions per Base64URL char = max 209 chars)
 * plus ticket records into a compact QR-friendly payload (~250 chars total).
 */
export function encodeProgressQrPayload(
  progressMap: Record<string, UserQuestionProgress>,
  ticketRecords: Record<number, TicketAttemptRecord>,
  allQuestionIds: string[]
): string {
  const ts36 = Date.now().toString(36);
  let qChars = '';

  for (let i = 0; i < allQuestionIds.length; i += 2) {
    const v0 = packItem(progressMap[allQuestionIds[i]]);
    const v1 =
      i + 1 < allQuestionIds.length
        ? packItem(progressMap[allQuestionIds[i + 1]])
        : 0;
    qChars += B64URL[(v0 << 3) | v1];
  }

  // Trim trailing 'A' (both slots unseen & unbookmarked)
  qChars = qChars.replace(/A+$/, '');

  const tParts = Object.values(ticketRecords || {})
    .filter((t) => t && typeof t.ticketId === 'number')
    .map(
      (t) =>
        `${t.ticketId}_${t.passed ? 1 : 0}_${t.score}_${t.totalQuestions}`
    )
    .join(',');

  return `Q1.${ts36}.${qChars}.${tParts}`;
}

export function buildProgressQrUrl(
  progressMap: Record<string, UserQuestionProgress>,
  ticketRecords: Record<number, TicketAttemptRecord>,
  allQuestionIds: string[]
): string {
  const payload = encodeProgressQrPayload(
    progressMap,
    ticketRecords,
    allQuestionIds
  );
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://www.networkstest.tech';
  return `${origin}/?sync=${payload}`;
}

export function decodeProgressQrPayload(
  rawInput: string,
  allQuestionIds: string[]
): {
  questions: Record<string, UserQuestionProgress>;
  tickets: Record<string, TicketAttemptRecord>;
} | null {
  let payload = rawInput.trim();
  if (!payload) return null;

  // Extract ?sync=... if user scanned or pasted a full URL
  if (payload.includes('sync=')) {
    try {
      const url = new URL(
        payload.startsWith('http') ? payload : `https://dummy.local/?${payload}`
      );
      const param = url.searchParams.get('sync');
      if (param) payload = param.trim();
    } catch {
      const match = payload.match(/[?&]sync=([^&#]+)/);
      if (match?.[1]) payload = decodeURIComponent(match[1]).trim();
    }
  }

  // Backward compatibility with EESIS1:...
  if (payload.startsWith('EESIS1:')) {
    return decodeProgressTransferCode(payload);
  }

  if (!payload.startsWith('Q1.')) return null;

  const parts = payload.split('.');
  if (parts.length < 3) return null;

  const tsMs = parseInt(parts[1], 36) || Date.now();
  const qChars = parts[2] || '';
  const tPart = parts[3] || '';

  const questions: Record<string, UserQuestionProgress> = {};

  for (let charIdx = 0; charIdx < qChars.length; charIdx++) {
    const val = B64URL.indexOf(qChars[charIdx]);
    if (val < 0) return null;

    const slots = [
      { idx: charIdx * 2, bits: (val >> 3) & 7 },
      { idx: charIdx * 2 + 1, bits: val & 7 },
    ];

    for (const slot of slots) {
      if (slot.idx >= allQuestionIds.length || slot.bits === 0) continue;
      const qId = allQuestionIds[slot.idx];
      const status = decodeStatusBits(slot.bits & 3);
      const bookmarked = Boolean(slot.bits & 4);

      questions[qId] = {
        questionId: qId,
        status,
        attempts: status === 'mastered' ? 2 : status === 'unseen' ? 0 : 1,
        correctStreak:
          status === 'mastered' ? 2 : status === 'correct' ? 1 : 0,
        bookmarked,
        ...(status !== 'unseen' ? { lastAnsweredAt: tsMs } : {}),
        ...(status === 'mistake' ? { lastMistakeAt: tsMs } : {}),
        ...(bookmarked ? { bookmarkUpdatedAt: tsMs } : {}),
      };
    }
  }

  const tickets: Record<string, TicketAttemptRecord> = {};
  if (tPart) {
    for (const entry of tPart.split(',')) {
      const [idStr, passedStr, scoreStr, totalStr] = entry.split('_');
      const ticketId = Number(idStr);
      if (!Number.isFinite(ticketId) || ticketId < 1) continue;
      const score = Number(scoreStr) || 0;
      const totalQuestions = Math.max(1, Number(totalStr) || 20);
      tickets[String(ticketId)] = {
        ticketId,
        completedAt: tsMs,
        passed: passedStr === '1',
        score,
        totalQuestions,
        mistakesCount: Math.max(0, totalQuestions - score),
        timeSpentSec: 0,
      };
    }
  }

  return { questions, tickets };
}

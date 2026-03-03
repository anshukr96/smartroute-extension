import { UsageLoggerAgent } from './usageLogger';
import { FeedbackEvent, ComplexityTier } from '../utils/types';

// ─── Quality Feedback Agent ───────────────────────────────────────────────────
//
// Handles developer feedback on response quality and uses it to improve
// future routing decisions.

export interface FeedbackResult {
  shouldReroute: boolean;
  rerouteTier: ComplexityTier | null;
  message: string;
}

export class FeedbackAgent {
  constructor(private readonly logger: UsageLoggerAgent) {}

  /**
   * Process a thumbs-up or thumbs-down event.
   * Returns whether the prompt should be re-routed and to which tier.
   */
  async processFeedback(opts: {
    usageRecordId: number;
    rating: 1 | -1;
    currentTier: ComplexityTier;
    comment?: string;
  }): Promise<FeedbackResult> {
    const { usageRecordId, rating, currentTier, comment } = opts;

    // Determine re-route tier
    let rerouteTier: ComplexityTier | null = null;
    let shouldReroute = false;

    if (rating === -1) {
      // Escalate to next tier on thumbs down
      if (currentTier < 3) {
        rerouteTier = (currentTier + 1) as ComplexityTier;
        shouldReroute = true;
      }
    }

    const event: FeedbackEvent = {
      usageRecordId,
      rating,
      comment,
      timestamp: Date.now(),
      reroutedToTier: rerouteTier ?? undefined,
    };

    this.logger.logFeedback(event);

    const message = rating === 1
      ? '👍 Response marked as helpful.'
      : rerouteTier
        ? `👎 Re-routing to Tier ${rerouteTier} model for a stronger response…`
        : '👎 Feedback recorded. (Already at highest tier.)';

    return { shouldReroute, rerouteTier, message };
  }

  /**
   * Generate a calibration report when enough feedback has accumulated.
   */
  getCalibrationReport(): string {
    return this.logger.calibrationReport();
  }
}

import { ModelRouter } from '../providers/modelRouter';
import { ClassificationResult, TaskType, ComplexityTier } from '../utils/types';

// ─── Task Classifier Agent ────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a task classification agent for a VS Code AI assistant.
Your job is to analyse a developer's prompt and classify it.

Output ONLY valid JSON — no markdown, no prose — in this exact shape:
{
  "taskType": "<one of: feature_build|bug_fix|refactor|architecture|brainstorm|explain|boilerplate|review|test_write|docs>",
  "complexityTier": <1|2|3>,
  "confidence": <0.0–1.0>,
  "rationale": "<one sentence>"
}

Complexity tiers:
  1 = simple/fast   → boilerplate, explain, docs, simple bug_fix
  2 = medium        → feature_build, refactor, review, test_write
  3 = complex/novel → architecture, brainstorm, novel bug_fix requiring deep analysis

Be conservative: when in doubt, choose the lower tier.`;

const FALLBACK: ClassificationResult = {
  taskType:       'feature_build',
  complexityTier: 2,
  confidence:     0.5,
  rationale:      'Classification failed — defaulting to Tier 2.',
};

export class ClassifierAgent {
  constructor(private readonly router: ModelRouter) {}

  async classify(userPrompt: string, taskHint?: TaskType): Promise<ClassificationResult> {
    let userMsg = `Classify this developer prompt:\n\n<prompt>\n${userPrompt}\n</prompt>`;
    if (taskHint) {
      userMsg += `\n\nParticipant mode hint: ${taskHint}`;
    }

    try {
      const defaultProvider = 'anthropic'; // Classifier always uses the cheapest model
      const raw = await this.router.callCheapSync(defaultProvider, SYSTEM_PROMPT, userMsg);
      return this.parse(raw);
    } catch (err) {
      console.error('[SmartRoute Classifier] Error:', err);
      return FALLBACK;
    }
  }

  private parse(raw: string): ClassificationResult {
    // Strip any accidental markdown fences
    const cleaned = raw.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
    const json = JSON.parse(cleaned) as ClassificationResult;

    // Validate fields
    const validTaskTypes: TaskType[] = [
      'feature_build','bug_fix','refactor','architecture','brainstorm',
      'explain','boilerplate','review','test_write','docs',
    ];
    if (!validTaskTypes.includes(json.taskType)) {
      json.taskType = 'feature_build';
    }

    const validTiers: ComplexityTier[] = [1, 2, 3];
    if (!validTiers.includes(json.complexityTier)) {
      json.complexityTier = ModelRouter.tierForTask(json.taskType);
    }

    json.confidence = Math.min(1, Math.max(0, json.confidence ?? 0.5));
    return json;
  }
}

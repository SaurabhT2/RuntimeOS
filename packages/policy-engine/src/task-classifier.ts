import type { ExecuteRequest, TaskType } from "@ai-gateway/core-contracts";
import type { CapabilityRequirement } from "./types.js";

/**
 * architecture Â§13.2 step 1: "maps the `TaskType` (and any schema/latency
 * constraints) to a required-capability set, e.g. `json_generation` +
 * `requiredSchema` -> `{supportsJsonMode: true}`."
 *
 * Static, deterministic, and total: every `TaskType` â€” known or a
 * deployment-registered custom one (`core-contracts`' `isKnownTaskType`
 * explicitly allows unrecognized strings) â€” gets a requirement back. Unknown
 * task types fall through to `DEFAULT_AFFINITY`, matching `core-contracts`'
 * own guidance not to treat an unmatched `TaskType` as an error.
 */
const CREATIVE_TASKS: ReadonlySet<TaskType> = new Set(["creative_writing", "marketing_content"]);
const REASONING_TASKS: ReadonlySet<TaskType> = new Set(["complex_reasoning", "code_generation"]);
const EXTRACTION_TASKS: ReadonlySet<TaskType> = new Set([
  "knowledge_extraction",
  "entity_extraction",
  "classification",
  "summarization",
]);

const DEFAULT_AFFINITY = { creativityAffinity: 0.3, reasoningAffinity: 0.3 };

function affinityForTask(task: TaskType): {
  creativityAffinity: number;
  reasoningAffinity: number;
} {
  if (CREATIVE_TASKS.has(task)) {
    return { creativityAffinity: 0.9, reasoningAffinity: 0.2 };
  }
  if (REASONING_TASKS.has(task)) {
    return { creativityAffinity: 0.2, reasoningAffinity: 0.9 };
  }
  if (EXTRACTION_TASKS.has(task)) {
    return { crea¶»§q«^
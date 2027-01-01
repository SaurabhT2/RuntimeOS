# R-15 — Capability and model registry completeness

Date: 2027-01-01

## Acceptance

The model and task capability registries must describe modality support, context limits, structured output, tool calling, streaming, embeddings and supported generation parameters, and expose deterministic filters for capability matching.

## Implementation

- Added a shared modality vocabulary: text, image, audio, video and document input; text, image, audio and video output.
- Model descriptors now carry independent input/output modalities and embedding support, including optional vector dimensions.
- Legacy descriptors are normalized by schema defaults to text-only input/output and embeddings disabled.
- Model Registry queries can filter input modality, output modality and embedding support in addition to existing context, JSON, tools, streaming and cost filters.
- Capability Registry task requirements can declare input/output modalities and embedding needs.
- Existing seed models explicitly declare text-only generation and no embeddings where the normalized execution contract does not support those modalities.
- Model-specific parameter envelopes remain represented by the existing parameter metadata. The Mistral Small 4 seed includes temperature and output-token bounds.

## Validation

- Model Registry: 50/50 tests passed.
- Capability Registry: 27/27 tests passed.
- Tests cover schema defaults, valid/invalid modality metadata, embedding dimensions and query filtering.
- Full workspace build, lint, typecheck, format check, dependency graph and test-coverage gates passed.

## Remote verification (2027-01-01)

- Published main implementation commit: `03b9b080276bcf433257c771ca812c8cb2d751dc`.
- GitHub Actions CI run [#399 / ID 53149655100](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53149655100) passed on that exact commit.
- The workflow completed format check, workspace build, PostgreSQL migrations, dependency-graph check, lint, typecheck, full coverage suite, live Vault Transit R-07 verification and coverage artifact upload.

## Boundary

The registry can represent multimodal and embedding capability, but a registry declaration does not itself add image/audio/video payload support to the normalized inference request contract. Models are only marked for modalities the execution path can actually invoke.

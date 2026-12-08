// Closed source sets for Run-1 validation attestations.
//
// Kept in a dependency-light module so both the bundle's strict S13 reader
// and the independent Step-6/7 report reader consume one exact list. A
// validator that carries a merely non-empty source list is not authority.

export const EVALUATOR_IMPLEMENTATION_SOURCES: ReadonlyArray<string> = Object.freeze([
  'src/run/goldHuntMath0EvaluatorCommissioning.ts',
  'src/run/goldHuntCandidateAuthority.ts',
  'src/run/goldHuntMath0Evaluation.ts',
  'src/run/goldHuntNoveltyCoverage.ts',
  'src/run/goldHuntNoveltyWarningAuthority.ts',
  'src/run/goldHuntCurriculumIdentityRegistries.ts',
  'src/run/goldHuntMathTechniqueComposition.ts',
  'src/run/goldHuntRun1BundleConstructor.ts',
]);

export const MANDATORY_ATTESTATION_SOURCES: ReadonlyArray<string> = Object.freeze([
  ...EVALUATOR_IMPLEMENTATION_SOURCES,
  'src/run/goldHuntAttestationSources.ts',
  'src/run/goldHuntGateManifests.ts',
  'src/run/check_gold_hunt_run1_readiness.ts',
  'src/run/goldHuntS12Authority.ts',
  'src/run/goldHuntCorpusProposal.ts',
  'scripts/generate_gold_math0_corpus_mining.ts',
  'scripts/generate_gold_s12_fresh_selection_freeze.ts',
  'scripts/generate_gold_adoption_records.ts',
  'scripts/generate_gold_live_activation_manifests.ts',
  'scripts/generate_gold_step67_mechanism_validation_report.ts',
  'scripts/generate_gold_novelty_inventory.ts',
  'scripts/generate_gold_s13_codex_validation_attestation.ts',
  'scripts/measure_gold_math0_non_vacuity.ts',
  'scripts/generate_gold_novelty_coverage_manifest.ts',
  'scripts/generate_gold_math0_fresh_corpus.ts',
  'scripts/goldFreezeCommon.ts',
  'src/run/math0PremiseSetEquivalence.ts',
  'src/run/goldHuntActivationManifests.ts',
  'src/run/goldHuntProductionProviders.ts',
  'src/run/goldHuntProductionCandidateAuthority.ts',
  'src/run/goldHuntStep67MechanismReport.ts',
  'src/domains/math0/alphaTransform.ts',
  'src/domains/math0/ast.ts',
  'src/domains/math0/verifier.ts',
  'src/core/audit/wallLedger.ts',
  'src/spike/passiveWallLedger.ts',
  'src/run/run_gold_hunt.ts',
]);

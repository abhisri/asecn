#!/usr/bin/env node
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const vision = [
  'visual_curriculum_test', 'visual_curriculum_vl2_test', 'visual_curriculum_vl2_grouping_test',
  'visual_curriculum_vl3_test', 'visual_curriculum_vl4_test', 'visual_curriculum_vl5_test',
  'visual_curriculum_vl6a_test', 'visual_curriculum_vl6b_test',
];
const base = [
  'governance_gates_test', 'universal_3domain_demo', 'indexed_matching_parity_test',
  'spatial_geo_slice1_test', 'spatial_geo_slice2_witness', 'spatial_eval_prep_controls_test',
  'vision_prototype_test', 'active_observation_test', 'complementary_focus_test',
];
const questions = [
  'vl6a_missing_rung_test', 'disagreement_test', 'reconsideration_test', 'residual_lesson_test',
  'question_memory_test', 'question_value_test', 'change_course_test', 'forecast_test',
];
const standard = [...vision, ...base, ...questions];
const suites = { vision, base, questions, default: standard, all: [...standard, 'pixel_reading_test'] };
const selection = process.argv[2] || 'default';
if (!Object.hasOwn(suites, selection)) throw new Error('Unknown test selection');
const failed = [];
for (const name of suites[selection]) {
  console.log('\nRunning ' + name);
  const inputs = name === 'vl6a_missing_rung_test'
    ? ['--vl5', 'demo/vl6a/vl5/vl5_procedure_library_freeze.json']
    : questions.includes(name) && name !== 'disagreement_test' ? ['demo'] : [];
  const run = spawnSync(process.execPath, [path.join(__dirname, 'run.js'), 'tests/' + name + '.ts', ...inputs], {
    cwd: path.dirname(__dirname), stdio: 'inherit',
  });
  if (run.error) throw run.error;
  if (run.status !== 0) failed.push(name);
}
console.log('\nSuites passed: ' + (suites[selection].length - failed.length) + '/' + suites[selection].length);
if (failed.length) {
  console.error('Failed suites:', failed.join(', '));
  process.exitCode = 1;
}

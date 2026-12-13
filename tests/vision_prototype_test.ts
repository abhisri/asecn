/**
 * Focused checks for the planar vision prototype:
 *   V1: Pure-TS PNG encode/decode RGBA round-trip & CRC integrity rejection.
 *   V2: Pixel-only adapter box extraction & y-down -> world y-up coordinate mapping.
 *   V3: Adapter predicate boundary (no derived `disjoint_xy`, no 3D predicates).
 *   V4: Scene 2 multi-step observation combination (empty fails, foundation solves).
 *   V5: Scene 3 visual practice -> reuse -> single-rule ablation & indexed parity.
 *   V6: 3-way unproved diagnosis separation (margin-uncertain vs open-3D vs contradicted).
 *   V7: End-to-end demo artifact generation into an isolated temporary directory.
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import {
  PNG_SIGNATURE,
  crc32,
  encodePngRgba,
  renderPlanarSceneToPng,
} from '../src/vision/planarSceneRenderer';
import {
  UnsupportedTransparencyError,
  decodePngRgba,
  extractPlanarObservationsFromPngBuffer,
} from '../src/vision/planarPerceptionAdapter';
import { answerPlanarVisionQuery } from '../src/vision/planarVisionPipeline';
import { UniversalECN } from '../src/core/universalEngine';
import { createSpatialGeoPack } from '../src/domains/spatialGeoPack';
import { runVisionPrototypeDemo } from '../scripts/vision_prototype_demo';

interface CheckResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];

function check(id: string, name: string, fn: () => string): void {
  try {
    const detail = fn();
    results.push({ id, name, passed: true, detail });
    console.log(`  [PASS] ${id}: ${name} — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail: msg });
    console.error(`  [FAIL] ${id}: ${name} — ${msg}`);
  }
}

async function checkAsync(id: string, name: string, fn: () => Promise<string>): Promise<void> {
  try {
    const detail = await fn();
    results.push({ id, name, passed: true, detail });
    console.log(`  [PASS] ${id}: ${name} — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail: msg });
    console.error(`  [FAIL] ${id}: ${name} — ${msg}`);
  }
}

async function main(): Promise<void> {
  console.log('\n=== Planar Vision Prototype Checks ===\n');

  // V1: PNG encode/decode pixel round-trip + CRC check
  check('V1', 'Pure-TS PNG encode/decode RGBA round-trip & CRC verification', () => {
    const width = 16;
    const height = 12;
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < rgba.length; i++) {
      rgba[i] = (i * 37 + 13) & 0xff;
    }
    const png = encodePngRgba(width, height, rgba);
    const decoded = decodePngRgba(png);
    assert.strictEqual(decoded.width, width);
    assert.strictEqual(decoded.height, height);
    assert.strictEqual(Buffer.compare(Buffer.from(decoded.rgba), Buffer.from(rgba)), 0);

    // Corrupt a byte inside IDAT and confirm CRC check throws
    const corrupted = Buffer.from(png);
    corrupted[corrupted.length - 20] ^= 0xff;
    assert.throws(() => decodePngRgba(corrupted), /CRC mismatch/i);
    return `${width}x${height} exact RGBA round-trip + CRC rejection verified`;
  });

  // V2: Pixel-only box extraction & coordinate conversion
  check('V2', 'Pixel-only bounding box extraction and y-down -> world y-up mapping', () => {
    const rendered = renderPlanarSceneToPng({
      width: 200,
      height: 120,
      rects: [
        { id: 'box_red', x: 20, y: 10, width: 40, height: 30 },
        { id: 'box_blue', x: 20, y: 70, width: 40, height: 30 },
      ],
    });
    const obs = extractPlanarObservationsFromPngBuffer(rendered.png);
    assert.strictEqual(obs.detectedObjects.length, 2);
    const red = obs.detectedObjects.find((o) => o.id === 'box_red')!;
    const blue = obs.detectedObjects.find((o) => o.id === 'box_blue')!;
    assert.deepStrictEqual(red.worldBounds, { xMin: 20, xMax: 60, yMin: 80, yMax: 110 });
    assert.deepStrictEqual(blue.worldBounds, { xMin: 20, xMax: 60, yMin: 20, yMax: 50 });
    assert.ok(obs.certainObservations.includes('above(box_red, box_blue)'));
    assert.ok(!obs.certainObservations.includes('above(box_blue, box_red)'));
    return `worldBounds exact; extracted=[${obs.certainObservations.join(', ')}]`;
  });

  // V3: Adapter never emits derived disjoint_xy or 3D predicates
  check('V3', 'Adapter boundary: zero disjoint_xy or 3D predicates emitted', () => {
    const rendered = renderPlanarSceneToPng({
      width: 300,
      height: 160,
      rects: [
        { id: 'box_blue', x: 20, y: 20, width: 100, height: 100 },
        { id: 'box_orange', x: 40, y: 40, width: 60, height: 60 },
        { id: 'box_red', x: 180, y: 40, width: 60, height: 60 },
      ],
    });
    const obs = extractPlanarObservationsFromPngBuffer(rendered.png);
    for (const s of obs.certainObservations) {
      assert.ok(!s.startsWith('disjoint_xy('), `Unexpected disjoint_xy from adapter: ${s}`);
      assert.ok(!s.startsWith('in_front('), `Unexpected 3D in_front from adapter: ${s}`);
      assert.ok(!s.startsWith('inside_3d('), `Unexpected 3D inside_3d from adapter: ${s}`);
      assert.ok(!s.startsWith('occludes('), `Unexpected 3D occludes from adapter: ${s}`);
    }
    assert.ok(obs.certainObservations.includes('covers_xy(box_blue, box_orange)'));
    assert.ok(obs.certainObservations.includes('left_of(box_blue, box_red)'));
    assert.ok(obs.singleViewNotes.length >= 1, 'Expected single-view 3D boundary note for covers_xy');
    return `certain=[${obs.certainObservations.join(', ')}], notes=${obs.singleViewNotes.length}`;
  });

  // Run the full demo once in an isolated temp directory and verify V4..V7 on its output
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-vision-proto-test-'));
  try {
    const bundle = await runVisionPrototypeDemo(tmpDir);
    const byId = new Map(bundle.scenes.map((s) => [s.id, s]));

    // V4: Multi-step ECN combination on Scene 2
    await checkAsync('V4', 'Scene 2 requires ECN to combine 3 adapter observations', async () => {
      const s2 = byId.get('scene2_combined_containment_chain')!;
      assert.strictEqual(s2.pipelineResult.directlyObservedByAdapter, false);
      assert.ok(!s2.pipelineResult.perception.certainObservations.includes('disjoint_xy(box_orange, box_red)'));
      assert.strictEqual(s2.emptyLibraryControl?.ecnStatus, 'UNSOLVED');
      assert.strictEqual(s2.emptyLibraryControl?.answerCategory, 'UNPROVED-BY-ECN-ENTAILED-BY-Z3');
      assert.strictEqual(s2.pipelineResult.answerCategory, 'ENTAILED-ECN-INFERRED');
      assert.strictEqual(s2.pipelineResult.ecnReport.finalStatus, 'SOLVED-climbed');
      return `empty=${s2.emptyLibraryControl?.ecnStatus} -> foundation=${s2.pipelineResult.ecnReport.finalStatus} (${s2.pipelineResult.answerCategory})`;
    });

    // V5: Scene 3 visual practice -> reuse -> ablation & indexed matching parity
    await checkAsync('V5', 'Scene 3 visual practice, reuse, single-rule ablation, and indexed parity', async () => {
      const s3 = byId.get('scene3_eval_distractors')!;
      const lc = s3.scene3LearningControl!;
      assert.ok(lc.acquiredRuleId.length > 0, 'Expected an acquired spatial rule from practice PNG');
      assert.ok(lc.practiceIndexBuildOps > 0, 'Expected positive practiceIndexBuildOps reported');
      assert.strictEqual(lc.foundationShallowStatus, 'UNSOLVED');
      assert.strictEqual(lc.practicedShallowStatus, 'SOLVED-reused');
      assert.ok(lc.practicedReusedRuleIds.includes(lc.acquiredRuleId));
      assert.strictEqual(lc.ablatedShallowStatus, 'UNSOLVED');
      assert.strictEqual(lc.restoredShallowStatus, 'SOLVED-reused');
      assert.strictEqual(lc.evalIndexedMatching.status, lc.evalReferenceMatching.status);
      assert.strictEqual(lc.evalIndexedMatching.packCalls, lc.evalReferenceMatching.packCalls);
      assert.ok(
        lc.evalIndexedMatching.ruleAttempts < lc.evalReferenceMatching.ruleAttempts,
        'Expected indexed matching to reduce ruleAttempts on extracted distractor scene',
      );
      return `acquired=${lc.acquiredRuleId} (practiceIndexOps=${lc.practiceIndexBuildOps}), shallow=${lc.foundationShallowStatus}->${lc.practicedShallowStatus}->${lc.ablatedShallowStatus}->${lc.restoredShallowStatus}, refAttempts=${lc.evalReferenceMatching.ruleAttempts}->idxAttempts=${lc.evalIndexedMatching.ruleAttempts}`;
    });

    // V6: 3-way unproved diagnosis separation (margin uncertain vs open 3D vs contradicted)
    await checkAsync('V6', '3-way unproved diagnosis: margin-uncertain vs open-3D vs contradicted', async () => {
      const s4 = byId.get('scene4_margin_uncertain')!;
      const s5 = byId.get('scene5_unobservable_3d')!;
      const s6 = byId.get('scene6_contact_trap_contradicted')!;
      assert.strictEqual(s4.pipelineResult.answerCategory, 'UNCERTAIN-PERCEPTION-MARGIN');
      assert.strictEqual(s4.pipelineResult.perception.uncertainObservations.length, 1);
      assert.strictEqual(s5.pipelineResult.answerCategory, 'OPEN-UNOBSERVABLE-3D');
      assert.strictEqual(s5.pipelineResult.diagnosticCheck.premisesPlusGoalConsistency, 'entailed');
      assert.strictEqual(s6.pipelineResult.answerCategory, 'CONTRADICTED');
      assert.strictEqual(s6.pipelineResult.diagnosticCheck.premisesPlusGoalConsistency, 'inconsistent-premises');
      return `scene4=${s4.pipelineResult.answerCategory}, scene5=${s5.pipelineResult.answerCategory}, scene6=${s6.pipelineResult.answerCategory}`;
    });

    // V7: Artifacts written cleanly (7 PNGs, JSON, HTML, all matched)
    await checkAsync('V7', 'Demo emits all 7 PNGs, JSON bundle, HTML report, and 6/6 matches', async () => {
      assert.strictEqual(bundle.allEvaluatorChecksMatched, true);
      const images = fs.readdirSync(path.join(tmpDir, 'images')).filter((f) => f.endsWith('.png'));
      assert.strictEqual(images.length, 7, `Expected 7 PNGs, found ${images.length}`);
      const html = fs.readFileSync(path.join(tmpDir, 'vision_demo_report.html'), 'utf8');
      assert.ok(html.includes('ASECN v0.1.0 — Smallest Planar Vision Prototype'));
      assert.ok(html.includes('Evaluator-Side Ground Truth'));
      assert.ok(html.includes('indexBuildOps='));
      const jsonParsed = JSON.parse(fs.readFileSync(path.join(tmpDir, 'vision_demo_results.json'), 'utf8'));
      assert.strictEqual(jsonParsed.scenes.length, 6);
      return `pngs=${images.length}, htmlBytes=${html.length}, matched=6/6`;
    });

    // V8: Unsupported transparency rejection (alpha=0, semi-transparent alpha, and RGB+tRNS chunk)
    await checkAsync('V8', 'Rejects fully transparent RGBA, semi-transparent RGBA, and RGB+tRNS PNGs', async () => {
      const rendered = renderPlanarSceneToPng({
        width: 120,
        height: 60,
        rects: [
          { id: 'box_red', x: 10, y: 10, width: 30, height: 30 },
          { id: 'box_blue', x: 70, y: 10, width: 30, height: 30 },
        ],
      });

      // 1) Fully transparent RGBA (alpha=0 on all pixels with hidden RGB)
      const fullTrans = new Uint8Array(rendered.rgba);
      for (let i = 3; i < fullTrans.length; i += 4) fullTrans[i] = 0;
      const fullTransPng = encodePngRgba(rendered.width, rendered.height, fullTrans);
      assert.throws(
        () => extractPlanarObservationsFromPngBuffer(fullTransPng),
        UnsupportedTransparencyError,
      );

      // End-to-end pipeline must also refuse with 0 verifier calls
      const transPath = path.join(tmpDir, 'transparent_probe.png');
      fs.writeFileSync(transPath, fullTransPng);
      const eng = new UniversalECN(createSpatialGeoPack(), { maxVerifierCalls: 50, enableIndexedMatching: true });
      await assert.rejects(
        () => answerPlanarVisionQuery(transPath, 'left_of(box_red, box_blue)', eng),
        UnsupportedTransparencyError,
      );
      assert.strictEqual(eng.verifier.calls, 0, 'Transparent PNG must fail before invoking verifier');

      // 2) Single semi-transparent pixel (alpha=200)
      const semiTrans = new Uint8Array(rendered.rgba);
      semiTrans[3] = 200;
      const semiTransPng = encodePngRgba(rendered.width, rendered.height, semiTrans);
      assert.throws(
        () => extractPlanarObservationsFromPngBuffer(semiTransPng),
        UnsupportedTransparencyError,
      );

      // 3) 8-bit RGB PNG (colorType=2) with a valid-CRC tRNS transparency chunk
      const mkChunk = (type: string, data: Buffer): Buffer => {
        const typeBuf = Buffer.from(type, 'ascii');
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(data.length, 0);
        const crcBuf = Buffer.alloc(4);
        crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
        return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
      };
      const w = 4;
      const h = 4;
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(w, 0);
      ihdr.writeUInt32BE(h, 4);
      ihdr[8] = 8; // bit depth
      ihdr[9] = 2; // RGB
      const trns = Buffer.from([0x00, 0xf4, 0x00, 0xf6, 0x00, 0xf9]); // 6-byte RGB transparent color
      const rawRgb = Buffer.alloc((w * 3 + 1) * h, 0);
      const idat = zlib.deflateSync(rawRgb);
      const trnsPng = Buffer.concat([
        PNG_SIGNATURE,
        mkChunk('IHDR', ihdr),
        mkChunk('tRNS', trns),
        mkChunk('IDAT', idat),
        mkChunk('IEND', Buffer.alloc(0)),
      ]);
      assert.throws(
        () => extractPlanarObservationsFromPngBuffer(trnsPng),
        UnsupportedTransparencyError,
      );

      return 'fullAlpha0=rejected(0 verifier calls), semiAlpha200=rejected, rgb+tRNS=rejected';
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const passed = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passed}/${results.length} checks passed.`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
